import {PROMPT,ask,endpoint} from './llm.js';
const KEY='ai-vision:settings:1:'+new URL('./',import.meta.url).pathname;
const defaults={
  provider:'DeepSeek',mode:'direct',base:'https://api.deepseek.com',proxy:'',model:'deepseek-flash',
  lang:'rus+eng',width:1280,roiW:85,roiH:65,opacity:35,
  explain:false,reuseAnswers:false,timeout:30,prompt:PROMPT
};
export function loadSettings(){
  const s={...defaults,secret:''};
  try{
    const raw=JSON.parse(localStorage.getItem(KEY));
    for(const k of Object.keys(defaults)) if(typeof raw?.[k]===typeof defaults[k]) s[k]=raw[k];
  }catch{}
  return s;
}

export function persist(s){
  const copy={};
  for(const k of Object.keys(defaults)) copy[k]=s[k];
  try{localStorage.setItem(KEY,JSON.stringify(copy));return true}catch{return false}
}

export function settingsPanel({current,save,clear,toast}){
  const form=document.querySelector('#form'), dialog=document.querySelector('#prefs');
  const f=form.elements;
  const notice=document.querySelector('#notice'),result=document.querySelector('#testResult');
  const test=document.querySelector('#test');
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
    for(const [k,v] of Object.entries(settings)) {
      if(typeof v==='boolean') f[k].checked=v;
      else f[k].value=v;
    }
    refresh();
  }
  function read(){
    const s={secret:f.secret.value.trim()};
    for(const [k,v] of Object.entries(defaults)) {
      s[k]=typeof v==='boolean'?f[k].checked:typeof v==='number'?Number(f[k].value):f[k].value.trim();
    }
    if(!s.prompt) throw new Error('Восстановите системный промпт.');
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
    if(!confirm('Сбросить настройки, удалить ключ из памяти и очистить кеш ответов?')) return;
    abort();clear();
    const s={...defaults,secret:''};
    fill(s);save(s);dialog.close();toast('Настройки сброшены');
  };
  document.querySelector('#clearCache').onclick=e=>{
    clear();e.target.textContent='Кеш очищен';
    setTimeout(()=>e.target.textContent='Очистить кеш ответов',1800);
  };
  test.onclick=async()=>{
    if(!form.reportValidity()) return;
    const run=check=new AbortController();
    test.disabled=true;
    result.textContent='Проверяем…';result.className='';
    try{
      const data=await ask(read(),[{id:'L1',text:'Сколько будет два плюс два?'}],run.signal);
      if(!run.signal.aborted) result.textContent='Связь установлена. '+data.answer;
    }catch(e){if(!run.signal.aborted){result.className='error';result.textContent=e.message}}
    finally{if(check===run) abort()}
  };
  form.onsubmit=e=>{
    e.preventDefault();
    try{const s=read();abort();save(s);dialog.close()}catch(err){notice.textContent=err.message}
  };
  return focusLang=>{
    fill(current());
    dialog.showModal();
    dialog.scrollTop=0;
    if(focusLang){f.lang.scrollIntoView({block:'center'});f.lang.focus({preventScroll:true})}
  };
}
