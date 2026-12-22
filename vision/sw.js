const VERSION='1.4.0';
const prefix='ai-vision:'+self.registration.scope+':';
const name=prefix+VERSION;
const shell=['./','index.html','styles.css','app.js','camera.js','llm.js','settings.js','pwa.js',
  'manifest.webmanifest','logo.svg','scan.svg','icons/icon-180.png','icons/icon-192.png','icons/icon-512.png','icons/icon-maskable-512.png',
  'vendor/manrope-cyrillic-wght-normal.woff2','vendor/manrope-latin-wght-normal.woff2'];
const url=path=>new URL(path,self.registration.scope).href;
const allowed=new Set(shell.map(url));

self.oninstall=e=>e.waitUntil((async()=>{
  const cache=await caches.open(name);
  await cache.addAll(shell.map(x=>new Request(url(x),{cache:'reload'})));
})());
self.onactivate=e=>e.waitUntil((async()=>{
  for(const key of await caches.keys()) if(key.startsWith(prefix)&&key!==name) await caches.delete(key);
  await self.clients.claim();
})());

self.onmessage=e=>{
  if(e.data==='activate') e.waitUntil(self.skipWaiting());
};
self.onfetch=e=>{
  const r=e.request;
  if(r.method!=='GET') return;
  const scope=new URL(self.registration.scope);
  if(r.mode==='navigate'){
    const p=new URL(r.url);
    if(p.origin!==scope.origin || p.pathname!==scope.pathname && p.pathname!==scope.pathname+'index.html') return;
    e.respondWith((async()=>{
      try{
        const res=await fetch(r,{cache:'no-store'});
        if(res.ok && (await res.clone().text()).includes('data-release="'+VERSION+'"')) return res;
      }catch{}
      return await (await caches.open(name)).match(url('index.html'))||Response.error();
    })());
    return;
  }
  if(!allowed.has(r.url)||r.headers.has('authorization')) return;
  e.respondWith((async()=>{
    const cache=await caches.open(name);
    const hit=await cache.match(r);
    return hit || fetch(r);
  })());
};
