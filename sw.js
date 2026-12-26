const VERSION='0.6.0';
const PREFIX='ruokahuolto-phone-shell-'+self.registration.scope+'-';
const CACHE=PREFIX+VERSION;
const SHELL=['./','./index.html','./style.css','./app.mjs','./model.mjs','./storage.mjs','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png'];
const scope=new URL(self.registration.scope);
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  await cache.addAll(SHELL.map(path=>new Request(new URL(path,scope),{cache:'reload'})));
})()));
self.addEventListener('message',event=>{
  if(event.data==='SKIP_WAITING')event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(PREFIX)&&key!==CACHE)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||url.origin!==scope.origin||!url.pathname.startsWith(scope.pathname))return;
  // Catalog always comes from the network, with an IndexedDB fallback in app.mjs.
  if(url.pathname===new URL('./data.json',scope).pathname)return;
  if(event.request.mode==='navigate'){
    event.respondWith((async()=>{
      const cache=await caches.open(CACHE);
      return (await cache.match(new URL('./',scope).href))||fetch(event.request);
    })());return;
  }
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    return (await cache.match(event.request))||fetch(event.request);
  })());
});
