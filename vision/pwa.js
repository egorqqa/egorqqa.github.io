const install={prompt:null,installed:false};

export function isAppInstalled(){
  return install.installed || navigator.standalone===true ||
    matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: standalone)').matches;
}
export function shortcutState(){
  return {installed:isAppInstalled(),available:!!install.prompt};
}
export function shortcutHelp(){
  const ua=navigator.userAgent||'';
  const ios=/iPad|iPhone|iPod/.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  if(ios) return 'Нажмите «Поделиться» → «На экран „Домой“» → «Добавить». Значок — логотип AI Vision.';
  if(/Android/i.test(ua)) return 'Нажмите ⋮ в браузере → «Установить приложение» или «Добавить на главный экран». Значок — логотип AI Vision.';
  return 'Нажмите значок установки в адресной строке или откройте меню браузера → «Установить AI Vision». Значок — логотип AI Vision.';
}
export async function createShortcut(){
  if(isAppInstalled() && !install.prompt) return 'installed';
  if(!install.prompt) return 'manual';
  const prompt=install.prompt;
  install.prompt=null;
  try{
    await prompt.prompt();
    const choice=await prompt.userChoice;
    if(choice?.outcome==='accepted'){
      install.installed=true;
      return 'created';
    }
    return 'dismissed';
  }catch{return 'manual'}
}

window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();
  install.prompt=event;
});
window.addEventListener('appinstalled',()=>{
  install.prompt=null;
  install.installed=true;
});

export async function registerPWA(){
  const info=document.querySelector('#offlineInfo');
  const retry=document.querySelector('#retryCache');
  const fail=()=>{
    info.textContent='Не удалось сохранить приложение для работы без сети. Проверьте свободное место и интернет.';
    retry.hidden=false;
  };
  const ready=()=>{
    info.textContent='Приложение доступно без сети. Для ответов ИИ нужен интернет.';
    retry.hidden=true;
  };
  retry.onclick=()=>location.reload();
  if(!('serviceWorker' in navigator)){
    info.textContent='Автономный запуск недоступен. Проверьте HTTPS и настройки браузера.';
    return;
  }
  const sw=navigator.serviceWorker;
  const ownWorker=new URL('./sw.js',import.meta.url).href;
  let controlled=sw.controller?.scriptURL===ownWorker;
  sw.addEventListener('controllerchange',()=>{
    if(sw.controller?.scriptURL!==ownWorker) return;
    if(controlled) location.reload();
    controlled=true;
  });
  try{
    const registration=await sw.register('./sw.js',{scope:'./',updateViaCache:'none'});
    function update(){
      if(!registration.waiting || !sw.controller) return;
      document.querySelector('#update').hidden=false;
      document.querySelector('#restart').onclick=()=>registration.waiting?.postMessage('activate');
    }
    update();
    registration.onupdatefound=()=>{
      const worker=registration.installing;
      worker.onstatechange=()=>{
        if(worker.state==='installed') setTimeout(update,100);
      };
    };
    if(!registration.active){
      const installing=registration.installing || registration.waiting;
      if(!installing){
        info.textContent='Сохранение приложения ещё не завершено. Перезагрузите страницу.';
        retry.hidden=false;
        return;
      }
      await new Promise((resolve,reject)=>{
        const check=()=>{
          if(installing.state==='activated') resolve();
          if(installing.state==='redundant') reject(new Error('Installation failed'));
        };
        installing.addEventListener('statechange',check);
        check();
      }).catch(()=>{throw new Error('Installation failed')});
    }
    ready();
  }catch{fail()}
}
