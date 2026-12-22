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
