import {acquire,attach,release,snapshot,cameraError} from './camera.js';
import {ask,configured} from './llm.js';
import {loadSettings,persist,settingsPanel} from './settings.js';
import {registerPWA} from './pwa.js';

const $=selector=>document.querySelector(selector);
const video=$('video'),photo=$('#photo');
const state={s:loadSettings(),session:null,track:null,live:false,shot:null,showStill:false};
const IDLE='Наведите камеру на тест и нажмите «Снять»';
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
function answer(text=IDLE,style=''){
  $('#answer').className=style;
  $('#answer').textContent=text;
  $('#connect').hidden=true;
  $('#retry').hidden=true;
}
function controls(){
  const {live,session,shot,s}=state;
  const busy=!!shot?.request;
  const frozen=!!shot && state.showStill;
  $('#view').classList.toggle('live',live);
  $('#view').classList.toggle('frozen',frozen);
  photo.hidden=!frozen;
  $('#start').hidden=live;
  $('#start span').textContent=session&&!live?'Отменить':'Включить камеру';
  $('#start use').setAttribute('href',session&&!live?'#pause':'#camera');
  $('#capture').hidden=$('#stop').hidden=!live;
  $('#flash').hidden=!live || frozen;
  // The stream stays live under the still. After the answer arrives the same
  // camera button takes the next photo immediately.
  $('#capture').disabled=busy || !live || !!state.track?.muted || video.readyState<2;
  $('#capture span').textContent=shot?'Снять ещё':'Снять';
  $('#frame').style.width=s.roiW+'%';
  $('#frame').style.height=s.roiH+'%';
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
  const shot=state.shot;
  shot?.request?.abort();
  state.shot=null;
  state.showStill=false;
  releaseCamera();
  photo.width=photo.height=0;
  $('.panel').scrollTop=0;
  $('#hint').textContent='Наведите камеру на тест и нажмите «Снять»';
  answer();
  status(message,'camoff');
  controls();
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
    $('#hint').textContent='Поместите тест в рамку и нажмите «Снять»';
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

function display(shot,text){
  if(shot!==state.shot) return;
  // The answer stays on screen, while the preview returns to the live camera
  // so the next question can be framed straight away.
  state.showStill=false;
  controls();
  $('#hint').textContent='Наведите следующий тест и нажмите «Снять ещё»';
  answer(text,'ready');
  status('Ответ получен','stars');
}
async function send(shot){
  if(!shot || shot!==state.shot || shot.request) return;
  if(!configured(state.s)){
    status('Нужна настройка ИИ');
    answer('Подключите модель в настройках, чтобы отправить снимок в ИИ. Затем нажмите «Повторить запрос» или снимите заново.');
    $('#connect').hidden=false;
    state.showStill=false;
    controls();
    $('#hint').textContent='Наведите следующий тест и нажмите «Снять ещё»';
    return;
  }
  $('#retry').textContent='Повторить запрос';
  if(!navigator.onLine){
    status('Нет сети');
    answer('Снимок готов, но нет сети. Когда появится интернет, нажмите «Повторить запрос».','error');
    $('#retry').hidden=false;
    state.showStill=false;
    controls();
    $('#hint').textContent='Наведите следующий тест и нажмите «Снять ещё»';
    return;
  }
  const request=shot.request=new AbortController();
  state.showStill=true;
  controls();
  status('Запрос к ИИ','stars');
  answer('Отправляем фотографию и ждём ответ ИИ…');
  const started=performance.now();
  try{
    const text=await ask(state.s,shot.image,request.signal);
    if(shot!==state.shot || request.signal.aborted) return;
    display(shot,text);
    shot.elapsed=Math.round(performance.now()-started);
  }catch(e){
    if(shot!==state.shot || request.signal.aborted) return;
    status('Ошибка API','stars');
    state.showStill=false;
    controls();
    $('#hint').textContent='Проверьте ошибку или наведите следующий тест и нажмите «Снять ещё»';
    answer(e.message,'error');
    $('#retry').hidden=$('#connect').hidden=false;
  }finally{
    if(shot.request===request){
      shot.request=null;
      if(shot===state.shot) controls();
    }
  }
}
function capture(){
  if(!state.live || state.shot?.request || state.track?.muted || video.readyState<2) return;
  // The preview is live again after each answer. Drop the previous result now
  // so the crop geometry matches the visible frame, then take the next photo.
  state.shot=null;
  state.showStill=false;
  controls();
  let image;
  try{
    image=snapshot(video,state.s,photo);
  }catch{
    answer('Не удалось сделать снимок. Нажмите «Снять» ещё раз.','error');
    toast('Не удалось сделать снимок. Повторите попытку.');
    return;
  }
  // A new still replaces the previous one. The camera stream is not released,
  // so another tap on the same button captures and sends the next photo.
  const shot=state.shot={started:performance.now(),width:image.width,height:image.height,image:image.url,request:null};
  state.showStill=true;
  answer('Отправляем фотографию в ИИ…');
  status('Снимок сделан','scan');
  controls();
  send(shot);
}

const open=settingsPanel({
  current:()=>state.s,toast,
  save:s=>{
    state.s=s;
    if(!persist(s)) toast('Изменения действуют только до закрытия страницы');
    controls();
  }
});
function preferences(){stop();open()}
$('#settings').onclick=$('#connect').onclick=preferences;
$('#start').onclick=()=>state.session?stop():start();
$('#stop').onclick=()=>stop();
$('#capture').onclick=capture;
$('#retry').onclick=()=>send(state.shot);
window.addEventListener('online',network);
window.addEventListener('offline',network);
document.addEventListener('visibilitychange',()=>{
  if(document.hidden && state.session) stop();
});
window.addEventListener('pagehide',()=>{stop();state.s.secret='';$('#form').elements.secret.value=''});
controls();network();registerPWA();
