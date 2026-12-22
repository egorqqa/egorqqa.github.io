import {acquire,attach,release,region,snapshot,cameraError} from './camera.js';
import {prepare,recognize,stopOCR} from './ocr.js';
import {geometry,draw} from './overlay.js';
import {readable,cacheKey,AnswerCache} from './question.js';
import {ask,configured} from './llm.js';
import {loadSettings,persist,settingsPanel} from './settings.js';
import {registerPWA} from './pwa.js';

const $=selector=>document.querySelector(selector);
const video=$('video'),photo=$('#photo'),marks=$('#marks'),cache=new AnswerCache();
const state={s:loadSettings(),session:null,track:null,live:false,shot:null};
let toastTimer;
function toast(message){
  clearTimeout(toastTimer);
  $('#toast').textContent=message;
  $('#toast').hidden=false;
  toastTimer=setTimeout(()=>$('#toast').hidden=true,3600);
}
function status(message,icon='scan'){
  $('#status span').textContent=message;
  $('#status use').setAttribute('href','#'+icon);
}
function answer(text='Сделайте снимок, чтобы получить ответ',style='',note=''){
  $('#answer').className=style;
  $('#answer').textContent=text;
  $('#explain').textContent=note;
  $('#explain').hidden=!note;
  $('#connect').hidden=true;
  $('#retry').hidden=true;
}
function controls(){
  const {live,session,shot,s}=state;
  $('#view').classList.toggle('live',live || !!shot);
  $('#view').classList.toggle('frozen',!!shot);
  photo.hidden=!shot;
  $('#start').hidden=live;
  $('#start span').textContent=shot?'Новый снимок':session?'Отменить':'Включить камеру';
  $('#start use').setAttribute('href',session?'#pause':'#camera');
  $('#capture').hidden=$('#flash').hidden=$('#stop').hidden=!live;
  $('#capture').disabled=!live || !!state.track?.muted;
  $('#frame').style.width=s.roiW+'%';
  $('#frame').style.height=s.roiH+'%';
  $('#language span').textContent=({'rus+eng':'RU + EN',rus:'RU',eng:'EN'})[s.lang];
}
function network(){
  $('#network').classList.toggle('off',!navigator.onLine);
  $('#network').textContent=navigator.onLine?'Онлайн':'Офлайн';
}
function releaseCamera(){
  state.session?.abort();
  state.session=state.track=null;
  state.live=false;
  release(video.srcObject);
  video.srcObject=null;
  $('#flash').disabled=true;
  $('#flash').setAttribute('aria-pressed','false');
  $('#zoom').hidden=true;
}
function stop(message='Камера выключена'){
  releaseCamera();
  const shot=state.shot;
  state.shot=null;
  shot?.request?.abort();
  if(shot?.reading) stopOCR();
  photo.width=photo.height=0;
  draw(marks);
  $('#recognized').open=false;
  $('#recognized').hidden=true;
  $('pre').textContent=$('#metrics').textContent='';
  $('.panel').scrollTop=0;
  $('#hint').textContent='Наведите камеру на вопрос';
  answer();status(message,'camoff');controls();
}
async function start(){
  stop();
  const session=state.session=new AbortController();
  const valid=()=>state.session===session;
  controls();status('Запрашиваем доступ','camera');
  try{
    const stream=await acquire();
    if(!valid()){release(stream);return}
    const track=state.track=stream.getVideoTracks()[0];
    track.onended=()=>{if(valid()){stop('Потерян сигнал');answer('Камера отключилась. Запустите её снова.','error')}};
    track.onmute=()=>{if(valid()){controls();status('Нет сигнала')}};
    track.onunmute=()=>{if(valid()){controls();status('Камера включена','camera')}};
    await attach(video,stream,session.signal);
    if(!valid()) return;
    const caps=track.getCapabilities?.()||{};
    if(caps.focusMode?.includes('continuous')){
      try{await track.applyConstraints({advanced:[{focusMode:'continuous'}]})}catch{}
      if(!valid()) return;
    }
    state.live=true;
    $('#flash').disabled=!caps.torch;
    $('#zoom').disabled=false;
    $('#zoom').hidden=!(caps.zoom && caps.zoom.max>caps.zoom.min);
    $('#zoom').textContent=(track.getSettings().zoom||1)+'×';
    $('#hint').textContent='Поместите весь вопрос в рамку';
    status('Камера включена','camera');
    controls();
  }catch(e){
    if(valid()){stop('Камера недоступна');answer(cameraError(e),'error')}
  }
}

async function adjust(key,value,el){
  const track=state.track;
  if(!track) return;
  el.disabled=true;
  try{
    await track.applyConstraints({advanced:[{[key]:value}]});
    if(track!==state.track) return;
    const actual=track.getSettings()[key];
    if(actual===undefined || (key==='torch' && actual!==value)) throw new Error();
    if(key==='torch') el.setAttribute('aria-pressed',String(actual));
    else el.textContent=Number(actual.toFixed(1))+'×';
    el.disabled=false;
  }catch{
    if(track===state.track) toast('Камера не поддерживает эту настройку');
  }
}
$('#flash').onclick=e=>adjust('torch',e.currentTarget.getAttribute('aria-pressed')!=='true',e.currentTarget);
$('#zoom').onclick=e=>{
  const {min,max,step}=state.track.getCapabilities().zoom;
  const z=state.track.getSettings().zoom||min;
  const next=z>=Math.min(3,max)?min:Math.min(max,z+Math.max(1,step||1));
  adjust('zoom',next,e.currentTarget);
};

function paint(){
  const shot=state.shot;
  if(!shot?.result?.ids.length || !photo.clientWidth || !photo.clientHeight){draw(marks);return}
  const g=geometry(photo.width,photo.height,photo.clientWidth,photo.clientHeight,
    {roiW:100,roiH:100,width:shot.width},'contain');
  draw(marks,shot.lines.filter(l=>shot.result.ids.includes(l.id)),g,state.s.opacity);
}
function display(shot,result){
  shot.result=result;
  const ok=result.status==='answered';
  const note=[result.warning,state.s.explain&&ok&&result.explanation,
    ok&&('Уверенность ИИ — '+({high:'высокая',medium:'средняя',low:'низкая'})[result.certainty]+'. Возможна ошибка.')].filter(Boolean).join(' ');
  answer(result.answer,ok?'ready':'',note);
  if(ok && result.options.length){
    $('#answer').replaceChildren(...result.options.map(text=>{
      const row=document.createElement('p');
      row.className='choice';
      row.textContent=text;
      return row;
    }));
  }
  status(ok?'Ответ получен':'Недостаточно данных','stars');
  paint();
}
async function query(shot){
  if(!shot?.readable || shot.request || state.shot!==shot) return;
  const key=cacheKey(state.s,shot.lines);
  const cached=state.s.reuseAnswers && cache.get(key);
  if(cached){display(shot,cached);$('#metrics').textContent=shot.metrics+' · из кеша';return}
  if(!configured(state.s)){
    status('Текст распознан');
    answer('Подключите модель в настройках для получения ответа.');
    $('#connect').hidden=false;
    $('#recognized').open=true;
    return;
  }
  if(document.hidden){
    status('Снимок готов');
    answer('Текст распознан. Нажмите «Отправить вопрос», чтобы получить ответ.');
    $('#retry').textContent='Отправить вопрос';
    $('#retry').hidden=false;
    return;
  }
  $('#retry').textContent='Повторить запрос';
  if(!navigator.onLine){
    status('Нет сети');
    answer('Текст распознан. Когда появится интернет, повторите запрос.');
    $('#retry').hidden=false;
    return;
  }
  const request=shot.request=new AbortController();
  const started=performance.now();
  status('Запрос к ИИ','stars');answer('ИИ обрабатывает вопрос…');
  try{
    const result=await ask(state.s,shot.lines,request.signal);
    if(shot!==state.shot || request.signal.aborted) return;
    if(state.s.reuseAnswers && result.status==='answered') cache.set(key,result);
    display(shot,result);
    $('#metrics').textContent=shot.metrics+' · API '+Math.round(performance.now()-started)+' мс · всего '+Math.round(performance.now()-shot.started)+' мс';
  }catch(e){
    if(shot!==state.shot || request.signal.aborted) return;
    status('Ошибка API');answer(e.message,'error');
    $('#retry').hidden=$('#connect').hidden=false;
  }finally{shot.request=null}
}
async function capture(){
  if(!state.live || state.shot || state.track.muted || video.readyState<2) return;
  const started=performance.now();
  let canvas;
  try{
    canvas=snapshot(video,region(video,state.s),photo);
  }catch{
    toast('Не удалось сделать снимок. Повторите попытку.');
    return;
  }
  // The still is complete. Further movement, focus changes and rotation cannot change the input.
  const shot=state.shot={started,width:canvas.width,reading:true};
  releaseCamera();
  controls();
  status('Снимок сделан');
  answer('Распознаю текст на снимке…');
  try{
    const instance=await prepare(state.s.lang,p=>{
      if(shot===state.shot) status('Загрузка OCR '+p+'%');
    });
    if(shot!==state.shot) return;
    status('Распознавание');
    const data=await recognize(instance,canvas);
    if(shot!==state.shot) return;
    shot.lines=data.lines;
    shot.metrics='OCR '+Math.round(performance.now()-started)+' мс';
    $('#metrics').textContent=shot.metrics;
    $('pre').textContent=shot.lines.map(l=>l.text).join('\n');
    $('#recognized').hidden=!shot.lines.length;
    shot.readable=readable(data);
    if(!shot.readable){
      status('Мало данных');
      answer('Сделайте новый снимок. Убедитесь, что вопрос и все варианты видны чётко.');
      $('#recognized').open=!!shot.lines.length;
      return;
    }
  }catch{
    if(shot===state.shot){
      stopOCR();status('Ошибка OCR');
      answer('Не удалось распознать снимок. Проверьте загрузку ресурсов OCR в настройках.','error');
    }
    return;
  }finally{
    canvas.width=0;
    shot.reading=false;
  }
  await query(shot);
}

const open=settingsPanel({
  current:()=>state.s,clear:()=>cache.clear(),toast,
  save:s=>{
    if(s.lang!==state.s.lang) stopOCR();
    cache.clear();state.s=s;
    if(!persist(s)) toast('Изменения действуют только до закрытия страницы');
    controls();
  }
});
function preferences(lang=false){stop();open(lang)}
$('#settings').onclick=$('#connect').onclick=()=>preferences();
$('#language').onclick=()=>preferences(true);
$('#start').onclick=()=>state.session?stop():start();
$('#stop').onclick=()=>stop();
$('#capture').onclick=capture;
$('#retry').onclick=()=>query(state.shot);
window.addEventListener('online',network);
window.addEventListener('offline',network);
new ResizeObserver(paint).observe(photo);
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden) return;
  if(state.session) stop();
  const shot=state.shot;
  if(shot?.request){
    shot.request.abort();
    status('Запрос остановлен');answer('Повторите запрос для этого снимка.');
    $('#retry').hidden=false;
  }
});
window.addEventListener('pagehide',()=>{stop();stopOCR();state.s.secret='';$('#form').elements.secret.value='';cache.clear()});
controls();network();registerPWA();
