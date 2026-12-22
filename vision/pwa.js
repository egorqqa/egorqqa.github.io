export async function registerPWA(){
  const info=document.querySelector('#offlineInfo');
  const retry=document.querySelector('#retryCache');
  const fail=()=>{
    info.textContent='Не удалось сохранить OCR для работы без сети. Проверьте свободное место и интернет.';
    retry.hidden=false;
  };
  retry.onclick=()=>location.reload();
  if(!('serviceWorker' in navigator)){
    info.textContent='Автономный режим недоступен. Проверьте HTTPS и настройки браузера.';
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
  sw.addEventListener('message',({source,data})=>{
    if(source?.scriptURL!==ownWorker) return;
    if(data?.type==='progress') info.textContent='Сохранение OCR для работы без сети · '+data.percent+'%';
    if(data?.type==='ready'){info.textContent='Ресурсы OCR доступны без сети';retry.hidden=true}
    if(data?.type==='failed') fail();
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
        if(worker.state==='redundant' && !registration.active) fail();
      };
    };
    // The parent site's worker may already be ready on the first visit.
    if(!registration.active){
      const installing=registration.installing || registration.waiting;
      if(!installing) return fail();
      await new Promise((resolve,reject)=>{
        const check=()=>{
          if(installing.state==='activated') resolve();
          if(installing.state==='redundant') reject(new Error('Installation failed'));
        };
        installing.addEventListener('statechange',check);
        check();
      });
    }
    retry.onclick=()=>{retry.hidden=true;registration.active.postMessage('offline')};
    retry.onclick();
  }catch{fail()}
}
