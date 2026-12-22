import {PROMPT,ask,endpoint} from './llm.js';
import {createShortcut,shortcutHelp,shortcutState} from './pwa.js';
const KEY='ai-vision:settings:1:'+new URL('./',import.meta.url).pathname;
const SCHEMA=2;
const defaults={
  provider:'DeepSeek',mode:'direct',base:'https://api.deepseek.com',proxy:'',model:'deepseek-flash',
  width:1280,roiW:85,roiH:65,timeout:60,prompt:PROMPT
};
export function loadSettings(){
  const s={...defaults,secret:''};
  try{
    const raw=JSON.parse(localStorage.getItem(KEY));
    for(const k of Object.keys(defaults)) if(typeof raw?.[k]===typeof defaults[k]) s[k]=raw[k];
    // Settings from 1.2.0 contain an OCR/JSON prompt. It is incompatible with
    // a photo sent to a vision model, so it is replaced once by the new one.
    if(raw && raw.schema!==SCHEMA) s.prompt=PROMPT;
  }catch{}
  return s;
}

export function persist(s){
  const copy={schema:SCHEMA};
  for(const k of Object.keys(defaults)) copy[k]=s[k];
  try{localStorage.setItem(KEY,JSON.stringify(copy));return true}catch{return false}
}

function samplePhoto(){
  const c=document.createElement('canvas');
  c.width=520;c.height=160;
  const x=c.getContext('2d');
  x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);
  x.fillStyle='#111';x.font='bold 34px Arial';
  x.fillText('2 + 2 = ?',30,62);
  x.font='30px Arial';x.fillText('A. 3     B. 4',30,122);
  return c.toDataURL('image/jpeg',0.9);
}

export function settingsPanel({current,save,toast}){
  const form=document.querySelector('#form'), dialog=document.querySelector('#prefs');
  const f=form.elements;
  const notice=document.querySelector('#notice'),result=document.querySelector('#testResult');
  const test=document.querySelector('#test');
  const shortcut=document.querySelector('#shortcut'),shortcutResult=document.querySelector('#shortcutResult');
  let check;
  function refresh(){
    const proxy=f.mode.value==='proxy';
    f.base.disabled=proxy;
    f.proxy.disabled=!proxy;
    f.base.parentElement.hidden=proxy;
    f.proxy.parentElement.hidden=!proxy;
    document.querySelector('#keyLabel').textContent=proxy?'Личный токен прокси':f.provider.value==='Ollama'?'API-ключ (если требуется)':'API-ключ';
    for(const el of form.querySelectorAll('[type=range]')) el.previousElementSibling.textContent=el.value+'%';
    notice.textContent=result.textContent='';
  }
  function fill(settings){
    for(const el of form.elements){
      if(!el.name || !(el.name in settings)) continue;
      if(el.type==='checkbox') el.checked=!!settings[el.name];
      else el.value=settings[el.name];
    }
    refresh();
  }
  function read(){
    const s={secret:f.secret.value.trim()};
    for(const [k,v] of Object.entries(defaults)) {
      s[k]=typeof v==='boolean'?f[k].checked:typeof v==='number'?Number(f[k].value):f[k].value.trim();
    }
    if(!s.prompt) throw new Error('Восстановите системный промпт.');
    if(!Number.isFinite(s.timeout) || s.timeout<5 || s.timeout>120) throw new Error('Таймаут должен быть от 5 до 120 секунд.');
    if(s.base) endpoint({...s,mode:'direct'});
    if(s.proxy) endpoint({...s,mode:'proxy'});
    return s;
  }
  function abort(){
    check?.abort();
    check=null;
    test.disabled=false;
  }
  form.addEventListener('input',e=>{
    abort();
    if(['mode','provider','base','proxy'].includes(e.target.name)) f.secret.value='';
    if(e.target===f.provider) {
      f.base.value=f.provider.value==='DeepSeek'?defaults.base:'';
      f.model.value=f.provider.value==='DeepSeek'?defaults.model:'';
    }
    refresh();
  });
  document.querySelector('#close').onclick=()=>dialog.close();
  dialog.onclose=()=>{abort();f.secret.value=''};
  window.addEventListener('pagehide',()=>{abort();dialog.close()});
  document.addEventListener('visibilitychange',()=>{if(document.hidden && check){abort();result.textContent='Проверка остановлена.'}});
  document.querySelector('#restore').onclick=()=>{abort();f.prompt.value=PROMPT;refresh()};
  document.querySelector('#reset').onclick=()=>{
    if(!confirm('Сбросить настройки и удалить ключ из памяти?')) return;
    abort();
    const s={...defaults,secret:''};
    fill(s);save(s);dialog.close();toast('Настройки сброшены');
  };
  shortcut.onclick=async()=>{
    shortcut.disabled=true;
    shortcutResult.className='';
    shortcutResult.textContent='Открываем установку…';
    let outcome;
    try{outcome=await createShortcut()}catch{outcome='manual'}
    if(outcome==='created'){
      shortcut.disabled=true;
      shortcutResult.textContent='Ярлык создан. Откройте AI Vision с главного экрана телефона.';
    }else if(outcome==='installed'){
      shortcut.disabled=true;
      shortcutResult.textContent='Ярлык уже создан: приложение открыто как установленное.';
    }else if(outcome==='dismissed'){
      shortcut.disabled=false;
      shortcutResult.textContent='Создание ярлыка отменено. Нажмите кнопку ещё раз, чтобы добавить вручную.';
    }else{
      shortcut.disabled=false;
      shortcutResult.textContent=shortcutHelp();
    }
  };
  test.onclick=async()=>{
    if(!form.reportValidity()) return;
    let s;
    try{s=read()}catch(e){result.className='error';result.textContent=e.message;return}
    const run=check=new AbortController();
    test.disabled=true;
    result.textContent='Проверяем…';result.className='';
    try{
      const data=await ask(s,samplePhoto(),run.signal);
      if(!run.signal.aborted) result.textContent='Связь установлена. '+(data.length>180?data.slice(0,180)+'…':data);
    }catch(e){if(!run.signal.aborted){result.className='error';result.textContent=e.message}}
    finally{if(check===run) abort()}
  };
  form.onsubmit=e=>{
    e.preventDefault();
    try{const s=read();abort();save(s);dialog.close()}catch(err){notice.textContent=err.message}
  };
  return ()=>{
    fill(current());
    shortcutResult.textContent='';
    shortcutResult.className='';
    shortcut.disabled=shortcutState().installed;
    if(shortcut.disabled) shortcutResult.textContent='Ярлык уже создан: приложение открыто как установленное.';
    dialog.showModal();
    dialog.scrollTop=0;
  };
}
