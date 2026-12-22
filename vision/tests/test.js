import {PROMPT,ask,payload,replyText,endpoint,configured} from '../llm.js';
import {region} from '../camera.js';

let count=0;
const errors=[];
function check(condition,label){
  count++;
  if(!condition) errors.push(label);
}
function mustFail(fn,label){try{fn();check(false,label)}catch{check(true,label)}}
async function mustFailAsync(promise,label){try{await promise;check(false,label)}catch{check(true,label)}}

const report=document.querySelector('#report');
try{
  check(PROMPT==='Распознай текст на фотографии. Выбери правильный ответ или несколько правильных ответов на тест. Пришли их.','Точный системный промпт');

  const image='data:image/jpeg;base64,'+'A'.repeat(64);
  const body=payload({model:'vision-model',prompt:PROMPT},image);
  check(body.model==='vision-model','Модель из настроек');
  check(body.stream===false,'Нестриминговый запрос');
  check(body.messages.length===2,'Два сообщения');
  check(body.messages[0].role==='system'&&body.messages[0].content===PROMPT,'Системная роль и промпт');
  check(body.messages[1].role==='user'&&Array.isArray(body.messages[1].content),'Фото в пользовательском сообщении');
  const picture=body.messages[1].content.find(part=>part.type==='image_url');
  check(picture?.image_url?.url===image,'Фото передано как data URL');
  check(picture?.image_url?.detail==='high','Полное разрешение фото');

  check(replyText({choices:[{message:{content:'  Б. Москва\n'}}]})==='Б. Москва','Обычный текстовый ответ');
  check(replyText({choices:[{message:{content:[{type:'text',text:'А, В'}]}}]})==='А, В','Ответ массивом частей');
  check(replyText({choices:[{message:{content:'Несколько\nстрок'}}]})==='Несколько\nстрок','Переносы строк сохранены');
  mustFail(()=>replyText({choices:[{message:{content:'   '}}]}),'Пустой ответ');
  mustFail(()=>replyText({choices:[]}),'Нет ответа');

  check(endpoint({base:'https://example.org/v1/'})==='https://example.org/v1/chat/completions','Путь Chat Completions');
  check(endpoint({mode:'proxy',proxy:'https://worker.example/chat/completions'})==='https://worker.example/chat/completions','Путь прокси не меняется');
  mustFail(()=>endpoint({base:'http://example.org/'}),'Только HTTPS');
  mustFail(()=>endpoint({base:'https://example.org/?key=x'}),'URL без параметров');
  mustFail(()=>endpoint({base:'https://user:pass@example.org/'}),'URL без логина');

  const direct={provider:'DeepSeek',mode:'direct',base:'https://example.org',model:'m',secret:'key'};
  check(configured(direct),'Прямое подключение настроено');
  check(!configured({...direct,secret:''}),'Нужен ключ прямого подключения');
  check(configured({...direct,provider:'Ollama',secret:''}),'Ollama может быть без ключа');
  check(!configured({...direct,mode:'proxy',proxy:''}),'Прокси требует URL');
  check(configured({...direct,mode:'proxy',proxy:'https://worker.example/chat/completions'}),'Прокси настроен');

  const video={videoWidth:1920,videoHeight:1080,clientWidth:393,clientHeight:462};
  const g=region(video,{roiW:85,roiH:65,width:1280});
  check(g.cw===781&&g.ch===702,'Кадрирование рамки');
  check(Math.abs(g.rx+g.rw/2-960)<.001&&Math.abs(g.ry+g.rh/2-540)<.001,'Рамка по центру видео');
  check(Math.abs(g.cw/g.ch-g.rw/g.rh)<.002,'Пропорции снимка сохранены');
  check(region(video,{roiW:85,roiH:65,width:640}).cw===640,'Ограничение ширины фото');
  mustFail(()=>region({videoWidth:0,videoHeight:0,clientWidth:0,clientHeight:0},{roiW:85,roiH:65,width:1280}),'Нет видеосигнала');

  const originalFetch=globalThis.fetch;
  let captured;
  globalThis.fetch=async (url,init)=>{
    captured={url,init};
    return new Response(JSON.stringify({choices:[{message:{content:'Правильный ответ: Б. Москва'}}]}),{status:200,headers:{'Content-Type':'application/json'}});
  };
  try{
    const settings={...direct,timeout:15,prompt:PROMPT};
    const result=await ask(settings,image,new AbortController().signal);
    check(result==='Правильный ответ: Б. Москва','ask возвращает текст для экрана');
    check(captured.url==='https://example.org/chat/completions','ask обращается к Chat Completions');
    check(captured.init.method==='POST'&&captured.init.headers.Authorization==='Bearer key','Метод и авторизация');
    const sent=JSON.parse(captured.init.body);
    check(sent.model==='m'&&sent.messages[0].content===PROMPT,'ask отправляет модель и промпт');
    check(sent.messages[1].content.some(part=>part.type==='image_url'&&part.image_url.url===image),'ask отправляет фотографию');
  }finally{globalThis.fetch=originalFetch}
  await mustFailAsync(ask(direct,'текст вместо фото',new AbortController().signal),'ask не отправляет текст вместо снимка');

  const manifest=await (await fetch('../manifest.webmanifest')).json();
  check(manifest.display==='fullscreen','Манифест открывает приложение на весь экран');
  check(manifest.display_override?.[0]==='fullscreen'&&manifest.display_override.includes('standalone'),'Запасной полноэкранный режим');
  const iconSizes=manifest.icons.map(icon=>icon.sizes);
  check(['192x192','512x512'].every(size=>iconSizes.includes(size))&&manifest.icons.some(icon=>icon.purpose==='maskable'),'Иконки ярлыка из логотипа в манифесте');
  const html=await (await fetch('../index.html')).text();
  check(!html.includes('В ИИ отправляется только')&&!html.includes('class="privacy"'),'Подсказка внизу главного экрана убрана');
  check(html.includes('id="shortcut"')&&html.includes('Создать ярлык'),'Кнопка создания ярлыка в настройках');
  check((await fetch('../icons/icon-180.png')).ok,'Значок 180×180 из логотипа доступен');

  report.textContent=(count-errors.length)+' из '+count+' проверок прошли.'+(errors.length?'\nОшибки:\n'+errors.join('\n'):'');
}catch(e){report.textContent='Ошибка теста · '+e.message}
report.className='done';
