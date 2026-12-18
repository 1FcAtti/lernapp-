import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import worker from '../worker/index.js';
import {handler} from '../server/trainer-single-user.js';

test('Sites API rejects cross-site writes, wrong methods and unknown actions',async()=>{
  const env={TRAINER_BACKEND_TOKEN:'test-only'};
  for(const [path,method,headers,status] of [
    ['/api/review','POST',{origin:'https://other.example'},403],
    ['/api/review','GET',{},405],['/api/delete','POST',{},404]]){
    const response=await worker.fetch(new Request('https://trainer.example'+path,{method,headers}),env);assert.equal(response.status,status);
  }
  assert.equal((await worker.fetch(new Request('https://trainer.example/api/profile'),{})).status,503);
});
test('Edge backend rejects calls with no secret or a wrong secret before database access',async()=>{
  for(const token of ['', 'a'.repeat(64)]){
    const response=await handler(new Request('https://edge.example',{method:'POST',headers:{'X-Trainer-Key':token},body:'{"action":"learning"}'}));
    assert.equal(response.status,401);
  }
});
test('browser backend verifies fixed identity and sends only same-origin requests',async()=>{
  const source=(await readFile(new URL('../web/backend.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replaceAll('export ','');
  const id='00000000-0000-4000-8000-000000000000',calls=[];
  let wrong=false;
  const context=vm.createContext({SINGLE_USER:{id,username:'adrian'},AbortController,setTimeout,clearTimeout,
    fetch:async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>url==='/api/profile'?{id:wrong?'another-user':id,username:'adrian'}:url==='/api/learning'?{cards:[],progress:[],events:[],imports:[]}:{user_id:id,flashcard_id:1,phase:3}};}});
  vm.runInContext(source+'\nglobalThis.api={loadProfile,loadLearning,reviewCard};',context);
  assert.equal((await context.api.loadProfile()).id,id);await context.api.loadLearning();
  await context.api.reviewCard(1,true,'sample-event',null);
  assert.ok(calls.every(c=>c.url.startsWith('/api/')&&c.options.credentials==='same-origin'));
  assert.ok(calls.every(c=>!c.options.headers.apikey&&!c.options.headers.Authorization));
  assert.ok(!('user_id' in JSON.parse(calls.at(-1).options.body)));
  wrong=true;await assert.rejects(()=>context.api.loadProfile(),/Benutzer-ID/);
});
