const VERSION='1.2.0';
const prefix='ai-vision:'+self.registration.scope+':';
const name=prefix+VERSION;
const shell=['./','index.html','styles.css','app.js','camera.js','ocr.js','question.js','llm.js','settings.js','overlay.js','pwa.js',
  'manifest.webmanifest','logo.svg','scan.svg','icons/icon-192.png','icons/icon-512.png','icons/icon-maskable-512.png',
  'vendor/manrope-cyrillic-wght-normal.woff2','vendor/manrope-latin-wght-normal.woff2','vendor/tesseract.min.js'];
const assets=['worker.min.js','rus.traineddata.gz','eng.traineddata.gz','tesseract-core-simd-lstm.wasm.js','tesseract-core-lstm.wasm.js'].map(x=>'vendor/'+x);
const url=path=>new URL(path,self.registration.scope).href;
const allowed=new Set([...shell,...assets].map(url));

self.oninstall=e=>e.waitUntil((async()=>{
  const cache=await caches.open(name);
  await cache.addAll(shell.map(x=>new Request(url(x),{cache:'reload'})));
})());
self.onactivate=e=>e.waitUntil((async()=>{
  for(const key of await caches.keys()) if(key.startsWith(prefix)&&key!==name) await caches.delete(key);
  await self.clients.claim();
})());

let warming;
async function warm(cache) {
  let n=0;
  for(const path of assets){
    if(!await cache.match(url(path))) await cache.add(new Request(url(path),{cache:'reload'}));
    n++;
    const clients=await self.clients.matchAll();
    clients.forEach(c=>c.postMessage({type:'progress',percent:Math.round(n*100/assets.length)}));
  }
}
self.onmessage=e=>{
  if(e.data==='activate') e.waitUntil(self.skipWaiting());
  if(e.data==='offline') e.waitUntil((async()=>{
    try{
      warming??=caches.open(name).then(warm).finally(()=>warming=null);
      await warming;
      e.source.postMessage({type:'ready'});
    }catch{e.source.postMessage({type:'failed'})}
  })());
};
self.onfetch=e=>{
  const r=e.request;
  if(r.method!=='GET'||!allowed.has(r.url)||r.headers.has('authorization')) return;
  e.respondWith((async()=>{
    const cache=await caches.open(name);
    if(r.mode==='navigate'){
      try{
        const res=await fetch(r,{cache:'no-store'});
        if(res.ok && (await res.clone().text()).includes('data-release="'+VERSION+'"')) return res;
      }catch{}
      return await cache.match(url('index.html'))||Response.error();
    }
    const hit=await cache.match(r);
    return hit || fetch(r);
  })());
};
