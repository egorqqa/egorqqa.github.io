export const PROMPT='Распознай текст на фотографии. Выбери правильный ответ или несколько правильных ответов на тест. Пришли их.';

export function endpoint(s) {
  const proxy=s.mode==='proxy';
  let url;
  try {url=new URL(proxy?s.proxy:s.base)} catch {throw new Error('Укажите полный HTTPS-адрес сервиса.')}
  if(url.protocol!=='https:' || url.username || url.password || url.search || url.hash)
    throw new Error('Нужен HTTPS-адрес без логина, пароля и параметров.');
  return url.href.replace(/\/+$/,'')+(proxy?'':'/chat/completions');
}

export function configured(s) {
  return !!(s.model && (s.mode==='proxy'?s.proxy && s.secret:s.base && (s.secret || s.provider==='Ollama')));
}

// OpenAI-compatible Chat Completions request with an inline image.
// The user's system prompt stays the only system instruction; the user turn
// contains the captured photo and a neutral caption.
export function payload(s,image) {
  return {
    model:s.model,
    messages:[
      {role:'system',content:s.prompt},
      {role:'user',content:[
        {type:'text',text:'Фотография теста.'},
        {type:'image_url',image_url:{url:image,detail:'high'}}
      ]}
    ],
    stream:false
  };
}

// Text is the result shown in the app. Accept a plain string and the content
// part arrays some compatible providers return instead.
export function replyText(data) {
  const content=data?.choices?.[0]?.message?.content;
  let text='';
  if(typeof content==='string') text=content;
  else if(Array.isArray(content)) text=content.map(part=>{
    if(typeof part==='string') return part;
    if(typeof part?.text==='string') return part.text;
    return '';
  }).join('\n');
  text=text.trim();
  if(!text) throw new Error('ИИ не вернул текстовый ответ. Повторите запрос или выберите модель с поддержкой изображений.');
  return text;
}

let next=0;
function delay(ms,signal) {
  return new Promise((resolve,reject)=>{
    const stop=()=>{clearTimeout(timer);reject(signal.reason)};
    const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve()},ms);
    signal.addEventListener('abort',stop,{once:true});
    if(signal.aborted) stop();
  });
}

export async function ask(s,image,signal) {
  if(!configured(s)) throw new Error('Заполните адрес, модель и ключ или токен.');
  if(typeof image!=='string' || !/^data:image\/(?:jpeg|png|webp);base64,/.test(image))
    throw new Error('Сначала сделайте снимок.');
  const url=endpoint(s);
  const body=JSON.stringify(payload(s,image));
  const headers={'Content-Type':'application/json'};
  if(s.secret) headers.Authorization='Bearer '+s.secret;
  const deadline=Date.now()+s.timeout*1000;
  for(let attempt=0;attempt<2;attempt++){
    if(next>=deadline) throw new Error('Лимит запросов. Повторите через '+Math.ceil((next-Date.now())/1000)+' с.');
    if(next>Date.now()) await delay(next-Date.now(),signal);
    if(signal.aborted) throw signal.reason;
    next=Date.now()+3000;
    const ctrl=new AbortController();
    const cancel=()=>ctrl.abort();
    signal.addEventListener('abort',cancel,{once:true});
    const timer=setTimeout(cancel,Math.max(1,deadline-Date.now()));
    try{
      const r=await fetch(url,{headers,method:'POST',body,signal:ctrl.signal,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'});
      if(signal.aborted) throw signal.reason;
      if(r.status===429 || r.status>=500){
        const retry=r.headers.get('Retry-After');
        const wait=retry?(Number.isFinite(+retry)?Date.now()+1000*Number(retry):Date.parse(retry)):0;
        next=Math.max(next,wait||Date.now()+3000*(attempt+1));
        if(!attempt && next<deadline) continue;
        throw new Error(r.status===429?'429 · Лимит запросов. Повторите позже.':'Сервис ИИ недоступен ('+r.status+'). Повторите позже.');
      }
      if([401,403].includes(r.status)) throw new Error(r.status+' · Проверьте ключ, токен и права доступа.');
      if(r.status===404) throw new Error('404 · Проверьте URL и Model ID.');
      if(!r.ok) throw new Error('Ошибка API '+r.status+'. Проверьте адрес, модель и поддержку изображений.');
      let data;
      try{data=await r.json()}catch(e){if(ctrl.signal.aborted) throw e; throw new Error('API вернул неверный формат данных.')}
      if(signal.aborted) throw signal.reason;
      return replyText(data);
    }catch(e){
      if(signal.aborted) throw signal.reason;
      if(ctrl.signal.aborted) throw new Error('Время ожидания API истекло. Проверьте сеть или увеличьте таймаут.');
      if(e instanceof TypeError) throw new Error(navigator.onLine?'Нет связи с API. Проверьте URL и сеть. При блокировке CORS настройте защищённый прокси.':'Нет сети. Для ответа ИИ нужно подключение к интернету.');
      throw e;
    }finally{
      clearTimeout(timer);
      signal.removeEventListener('abort',cancel);
    }
  }
}
