import {acquire,attach,release,region,snapshot,sample,moved,cameraError} from './camera.js';
import {prepare,recognize,stopOCR} from './ocr.js';
import {draw} from './overlay.js';
import {identity,readable,cacheKey,AnswerCache} from './question.js';
import {ask,configured} from './llm.js';
import {loadSettings,persist,settingsPanel} from './settings.js';
import {registerPWA} from './pwa.js';

const $=selector=>document.querySelector(selector);
const video=$('video'),marks=$('#marks'),cache=new AnswerCache();
const dialog=$('#resultDialog');
const idle='Здесь появится ответ после анализа';
const state={
  s:loadSettings(),session:null,live:false,track:null,generation:0,
  timer:0,motion:0,busy:false,reference:null,previous:null,
  question:'',presented:'',count:0,request:null,last:null,frame:null,failed:false
};
let toastTimer;
function toast(message){
  clearTimeout(toastTimer);
  $('#toast').textContent=message;
  $('#toast').hidden=false;
  toastTimer=setTimeout(()=>$('#toast').hidden=true,3600);
}
function status(message,icon=state.live?'scan':'camoff'){
  $('#status span').textContent=message;
  $('#status use').setAttribute('href','#'+icon);
}
function answer(text=idle,style='',note=''){
  $('#answer').className=style;
  $('#answer').textContent=text;
  $('#explain').textContent=note;
  $('#explain').hidden=!note;
  $('#connect').hidden=true;
  $('#openResult').hidden=style!=='ready';
}
function showResult(){
  const result=state.last;
  if(!state.live || dialog.open || result?.status!=='answered') return;
  const items=result.options.length?result.options:[result.answer];
  $('#resultText').replaceChildren(...items.map(text=>{
    const row=document.createElement('p');
    row.textContent=text;
    if(result.options.length) row.className='choice';
    return row;
  }));
  $('#resultNote').textContent=$('#explain').textContent;
  clearTimeout(state.timer);
  state.presented=state.question;
  dialog.showModal();
  $('.resultBody').scrollTop=0;
}
$('#openResult').onclick=showResult;
$('#dismissResult').onclick=()=>dialog.close();
dialog.onclose=()=>{
  $('#resultText').replaceChildren();
  $('#resultNote').textContent='';
  checkMotion();
  schedule();
};
function reset(){
  state.generation++;
  state.request?.abort();
  state.request=null;
  state.count=0;
  state.question='';
  state.reference=state.last=state.frame=null;
  $('#recognized').open=false;
  $('.panel').scrollTop=0;
  state.failed=false;
  draw(marks);answer();
  $('#recognized').hidden=true;
  $('pre').textContent=$('#metrics').textContent='';
}
function controls(){
  const active=!!state.session;
  $('#view').classList.toggle('live',state.live);
  $('#start span').textContent=state.live?'Пауза':active?'Отменить':'Включить камеру';
  $('#start use').setAttribute('href',active?'#pause':'#camera');
  $('#capture').disabled=!state.live || state.busy;
  $('#auto').checked=state.s.auto;
  $('#frame').style.width=state.s.roiW+'%';
  $('#frame').style.height=state.s.roiH+'%';
  $('#language span').textContent=({'rus+eng':'RU + EN',rus:'RU',eng:'EN'})[state.s.lang];
}
function network(){
  const online=navigator.onLine;
  $('#network').classList.toggle('off',!online);
  $('#network').textContent=online?'Онлайн':'Офлайн';
  if(state.live && state.failed && online) invalidate();
}
function stop(message='Пауза'){
  dialog.close();
  state.presented='';
  state.session?.abort();
  clearTimeout(state.timer);clearInterval(state.motion);
  release(video.srcObject);
  video.srcObject=null;
  state.session=state.track=state.previous=null;
  state.live=false;
  $('#flash').disabled=true;
  $('#flash').setAttribute('aria-pressed','false');
  $('#zoom').hidden=true;
  $('#hint').textContent='Наведите камеру на вопрос';
  reset();status(message);controls();
}
function invalidate(){
  if(!state.live) return;
  reset();
  state.previous=null;
  status('Камера включена','camera');
  $('#hint').textContent=state.s.auto?'Удерживайте камеру неподвижно':'Нажмите кнопку сканирования';
  schedule(450);
}
async function start(){
  const session=state.session=new AbortController();
  const valid=()=>state.session===session;
  controls();answer();status('Запрашиваем доступ','camera');
  try{
    const stream=await acquire();
    if(!valid()){release(stream);return}
    const track=state.track=stream.getVideoTracks()[0];
    track.onended=()=>{if(valid()){stop('Потерян сигнал');answer('Камера отключилась. Запустите её снова.','error')}};
    track.onmute=()=>{if(valid()&&state.live){reset();status('Нет сигнала')}};
    track.onunmute=()=>{if(valid()) invalidate()};
    await attach(video,stream,session.signal);
    if(!valid()) return;
    state.live=true;
    const caps=track.getCapabilities?.()||{};
    $('#flash').disabled=!caps.torch;
    $('#zoom').disabled=false;
    $('#zoom').hidden=!(caps.zoom && caps.zoom.max>caps.zoom.min);
    $('#zoom').textContent=(track.getSettings().zoom||1)+'×';
    controls();invalidate();
    state.motion=setInterval(checkMotion,240);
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
    invalidate();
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

function checkMotion(frame=state.frame){
  if(!state.live || video.readyState<2 || state.track.muted) return;
  const now=sample(video,region(video,state.s));
  if(moved(now,state.previous)||moved(now,state.reference,frame)) {
    if(state.frame||state.reference||state.question){
      reset();status('Движение');
      $('#hint').textContent=state.s.auto?'Держите камеру неподвижно':'Повторите сканирование';
      schedule(650);
    }
  }
  state.previous=now;
}
function schedule(ms=state.s.interval*1000){
  clearTimeout(state.timer);
  if(state.s.auto && state.live && !state.busy && !dialog.open) state.timer=setTimeout(()=>cycle(false),ms);
}
function metrics(api=0,total=0,cached=false) {
  const ms=v=>Math.round(v)+' мс';
  $('#metrics').textContent='OCR '+ms(state.frame.elapsed)+(cached?' · из кеша':api?' · API '+ms(api):'')+
    (total?' · всего '+ms(total):'')+(state.frame.elapsed>3000?' · Для ускорения уменьшите ширину OCR.':'');
}
function display(result) {
  const {lines,g}=state.frame;
  const ok=result.status==='answered';
  const note=[result.warning,state.s.explain&&ok&&result.explanation,
    ok&&('Уверенность ИИ — '+({high:'высокая',medium:'средняя',low:'низкая'})[result.certainty]+'. Возможна ошибка.')].filter(Boolean).join(' ');
  answer(result.options.join('\n') || result.answer,ok?'ready':'',note);
  status(ok?'Ответ получен':'Недостаточно данных','stars');
  draw(marks,lines.filter(l=>result.ids.includes(l.id)),g,state.s.opacity);
  if(ok && state.presented!==state.question) showResult();
}
async function query(key,generation) {
  const request=state.request=new AbortController();
  const startTime=performance.now(),cycleTime=state.firstSeen;
  status('Запрос к ИИ','stars');answer('Ищу ответ…');
  try{
    const result=await ask(state.s,state.frame.lines,request.signal);
    if(generation!==state.generation || request!==state.request) return;
    checkMotion();
    if(generation!==state.generation) return;
    if(state.s.cache && result.status==='answered') cache.set(key,result);
    state.last=result;display(result);
    metrics(performance.now()-startTime,performance.now()-cycleTime);
  }catch(e){
    if(generation!==state.generation || request!==state.request) return;
    state.failed=true;draw(marks);status('Ошибка API');
    answer(e.message,'error','Для повтора нажмите кнопку сканирования.');
    $('#connect').hidden=false;
  }finally{if(state.request===request) state.request=null}
}
function accept(frame,manual) {
  const {lines}=frame;
  const id=identity(lines);
  if(!readable(frame)){
    reset();status('Мало данных');
    $('#hint').textContent='Приблизьте камеру и держите ровно';
    answer('Покажите один вопрос целиком, со всеми вариантами.');
    if(lines.length){$('#recognized').hidden=false;$('pre').textContent=lines.map(l=>l.text).join('\n')}
    return;
  }
  if(id!==state.question){
    reset();state.question=id;state.reference=frame.thumb;state.firstSeen=frame.started;
  }
  state.frame=frame;
  state.count++;
  $('#hint').textContent='Один вопрос в рамке';
  $('#recognized').hidden=false;
  $('pre').textContent=lines.map(l=>l.text).join('\n');
  if(state.last){display(state.last);return}
  if(state.request || state.failed) return;
  metrics();
  if(!manual && state.count<state.s.stable){
    status('Стабилизация '+state.count+'/'+state.s.stable);
    $('#hint').textContent='Держите камеру неподвижно';return;
  }
  const key=cacheKey(state.s,lines);
  const cached=state.s.cache && cache.get(key);
  if(cached){
    state.last=cached;display(cached);metrics(0,performance.now()-state.firstSeen,true);return;
  }
  if(!configured(state.s)){
    status('Текст распознан');
    answer(navigator.onLine?'Для ответа подключите ИИ.':'Без сети доступно распознавание текста.');
    $('#connect').hidden=false;
    if(manual || state.count===state.s.stable) $('#recognized').open=true;
    return;
  }
  if(!navigator.onLine){
    state.failed=true;status('Нет сети');
    answer('Текст распознан. Для нового ответа ИИ нужен интернет.');
    $('#recognized').open=true;return;
  }
  query(key,state.generation);
}
async function cycle(manual){
  if(!state.live || state.busy || dialog.open) return;
  clearTimeout(state.timer);
  if(video.readyState<2 || state.track.muted){status('Нет сигнала');schedule();return}
  if(manual){state.presented='';reset()}
  state.busy=true;controls();
  const current=state.generation;
  const valid=()=>current===state.generation && state.live && !dialog.open;
  let canvas;
  try{
    if(!state.question) status('Подготовка OCR');
    const instance=await prepare(state.s.lang,p=>{if(valid()) status('Загрузка OCR '+p+'%')});
    if(!valid()) return;
    if(!state.question) status('Поиск текста');
    const started=performance.now(),g=region(video,state.s);
    const thumb=sample(video,g);
    state.reference??=thumb;
    canvas=snapshot(video,g);
    const data=await recognize(instance,canvas);
    if(!valid()) return;
    const frame={...data,g,thumb,started,elapsed:performance.now()-started};
    checkMotion(frame);
    if(valid()) accept(frame,manual);
  }catch{
    if(valid()){
      stopOCR();stop('Ошибка OCR');
      answer('Не удалось распознать кадр. Проверьте загрузку ресурсов OCR в настройках и запустите камеру снова.','error');
    }
  }finally{
    if(canvas) canvas.width=0;
    state.busy=false;controls();schedule();
  }
}

function store(){
  if(!persist(state.s)) toast('Изменения действуют только до закрытия страницы');
}
const open=settingsPanel({
  current:()=>state.s,clear:()=>cache.clear(),toast,
  save:s=>{
    if(s.lang!==state.s.lang && !state.busy) stopOCR();
    cache.clear();state.s=s;store();controls();
  }
});
function preferences(lang=false){if(state.session) stop();open(lang)}
$('#settings').onclick=$('#connect').onclick=()=>preferences();
$('#language').onclick=()=>preferences(true);
$('#start').onclick=()=>state.session?stop():start();
$('#capture').onclick=()=>cycle(true);
$('#auto').onchange=e=>{state.s.auto=e.target.checked;store();invalidate()};
window.addEventListener('online',network);
window.addEventListener('offline',network);
video.addEventListener('resize',invalidate);
window.addEventListener('orientationchange',invalidate);
new ResizeObserver(invalidate).observe(video);
document.addEventListener('visibilitychange',()=>{if(document.hidden && state.session) stop()});
window.addEventListener('pagehide',()=>{stop();stopOCR();state.s.secret='';$('#form').elements.secret.value='';cache.clear()});
controls();network();registerPWA();
