import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile,readdir} from 'node:fs/promises';
test('service worker precaches all app assets, starts offline, excludes APIs and private auth',async()=>{
 const files=await readdir(new URL('../web/',import.meta.url));
 const paths=['/',...files.filter(f=>f!=='sw.js').map(f=>'/'+f)];
 const source=(await readFile(new URL('../web/sw.js',import.meta.url),'utf8')).replace('__BUILD_HASH__','test').replace('__PRECACHE_FILES__',JSON.stringify(paths));
 const stores=new Map(),handlers={};let online=true,claimed=false,activated=false;
 const self={location:{origin:'https://trainer.example'},addEventListener:(k,f)=>handlers[k]=f,clients:{claim:async()=>{claimed=true;}},skipWaiting:()=>{activated=true;}};
 const caches={keys:async()=>[...stores.keys()],delete:async k=>stores.delete(k),open:async name=>{if(!stores.has(name))stores.set(name,new Map());const store=stores.get(name);return {put:async(k,v)=>store.set(k,v.clone()),match:async k=>store.get(k)?.clone()};}};
 class SWRequest extends Request{constructor(path,options){super(new URL(path,'https://trainer.example'),options);}}
 const fetch=async req=>{if(!online)throw TypeError('offline');const path=new URL(req.url).pathname;return new Response(path==='/'?'<main id="data-status"></main>':'asset '+path,{headers:{'Content-Type':path.endsWith('.js')?'text/javascript':'text/plain'}});};
 vm.runInNewContext(source,{self,caches,fetch,Request:SWRequest,URL});
 let task;handlers.install({waitUntil:p=>task=p});await task;
 assert.equal(stores.get('portugues-shell-test').size,paths.length);assert.equal(activated,false);
 handlers.activate({waitUntil:p=>task=p});await task;assert.equal(claimed,true);
 online=false;
 for(const path of paths){let response;handlers.fetch({request:new Request('https://trainer.example'+path),respondWith:p=>response=p});assert.equal((await response).status,200,path);}
 for(const path of ['/api/learning','/api/sync','/signin-with-chatgpt','/callback']){
  let intercepted=false;handlers.fetch({request:new Request('https://trainer.example'+path),respondWith:()=>{intercepted=true;}});assert.equal(intercepted,false,path);
 }
 handlers.message({data:'ACTIVATE_UPDATE'});assert.equal(activated,true);
});
