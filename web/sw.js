// Build replaces these two values with a content hash and the complete asset list.
const CACHE='portugues-shell-__BUILD_HASH__';
const FILES=__PRECACHE_FILES__;
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 for(const path of FILES){
  const response=await fetch(new Request(path,{credentials:'same-origin',cache:'reload',redirect:'error'}));
  if(!response.ok)throw Error('Offline installation failed: '+path);
  const type=response.headers.get('content-type')||'';
  if(path.endsWith('.js')&&!type.includes('javascript'))throw Error('Invalid script response');
  if(path==='/'&&!(await response.clone().text()).includes('id="data-status"'))throw Error('Not the app shell');
  await cache.put(path,response);
 }
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith('portugues-shell-')&&key!==CACHE)await caches.delete(key);
 await self.clients.claim();
})()));
self.addEventListener('message',event=>{if(event.data==='ACTIVATE_UPDATE')self.skipWaiting();});
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.method!=='GET'||url.origin!==self.location.origin)return;
 // Never cache APIs, private login redirects, callbacks, or credentials.
 if(url.pathname.startsWith('/api/')||!FILES.includes(url.pathname))return;
 event.respondWith((async()=>{
  const cached=await (await caches.open(CACHE)).match(url.pathname);
  if(cached)return cached;
  return fetch(event.request);
 })());
});
