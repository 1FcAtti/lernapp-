import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import * as core from '../web/core.js';
import * as learning from '../web/learning.js';
import * as phases from '../web/phase-view.js';
import * as practice from '../web/practice.js';
import {reviewTransition} from '../web/review-rules.js';
import {SINGLE_USER} from '../web/config.js';
import {planImport,insertSQL,normalize} from '../scripts/prepare-import.mjs';
const cards=JSON.parse(await readFile(new URL('../data/cards.json',import.meta.url)));
const source=(await readFile(new URL('../web/app.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'');
const userA=SINGLE_USER;
const fresh=()=>({cards:structuredClone(cards),progress:new Map(),events:[],imports:[],failAfterCommit:false});
function createApp({stored={},backend=fresh(),profile=userA,api={},holdSync}={}){
  const state=new Map(Object.entries(stored)),surfaces={},signals={};
  for(const id of ['app','data-status','brand','account','notice'])surfaces[id]={innerHTML:'',textContent:'',hidden:false,classList:{toggle(){}},handlers:{},addEventListener(name,fn){this.handlers[name]=fn;}};
  const actor=userA;
  const key=id=>actor.id+':'+id;
  function mark(id){if(!backend.progress.has(key(id)))backend.progress.set(key(id),{...learning.cardProgress(id,new Map()),user_id:actor.id,first_seen_at:new Date().toISOString()});return backend.progress.get(key(id));}
  const context=vm.createContext({
    ...core,...learning,...phases,...practice,createStories:()=>({close(){},resume(){},sync(){},active:false}),stopSpeech(){},speakPortuguese(){},esc:core.escapeHtml,crypto:webcrypto,URLSearchParams,structuredClone,
    installPWA(){},getSyncStatus:()=>({connection:'Online',pending:0}),saveUI:async()=>{},loadUI:async()=>null,
    synchronize:async()=>{if(holdSync)await holdSync;return ({cards:structuredClone(backend.cards),progress:structuredClone([...backend.progress.values()]),events:structuredClone(backend.events),imports:structuredClone(backend.imports)})},
    location:{hash:'',pathname:'/',search:''},
    document:{hidden:false,querySelector:s=>surfaces[s.slice(1)],addEventListener(k,fn){signals[k]=fn;}},
    localStorage:{getItem:k=>state.get(k)||null,setItem:(k,v)=>state.set(k,v)},
    window:{scrollTo(){},addEventListener(k,fn){signals[k]=fn;},history:{replaceState(){}}},setTimeout,clearTimeout,setInterval(){},console,
    openTrainer:async()=>{if(profile instanceof Error)throw profile;return {profile,refresh:true,snapshot:{cards:structuredClone(backend.cards),progress:structuredClone([...backend.progress.values()].filter(p=>p.user_id===userA.id)),events:structuredClone(backend.events.filter(e=>e.user_id===userA.id)),imports:structuredClone(backend.imports.filter(i=>i.user_id===userA.id))}}},
    markSeen:async id=>structuredClone(mark(id)),
    reviewCard:async(id,correct,eventId,testId)=>{
      const p=mark(id);
      if(!backend.events.some(e=>e.event_id===eventId&&e.user_id===actor.id)){
        Object.assign(p,reviewTransition(p,correct,new Date().toISOString()));p.correct_count+=Number(correct);p.incorrect_count+=Number(!correct);p.last_reviewed_at=new Date().toISOString();
        backend.events.push({user_id:actor.id,event_id:eventId,test_id:testId,flashcard_id:id,correct,phase_after:p.phase,reviewed_at:p.last_reviewed_at});
      }
      if(backend.failAfterCommit){backend.failAfterCommit=false;throw Error('Network lost after commit');}
      return structuredClone(p);
    },
    importLegacy:async(sourceKey,ids,history)=>{
      if(backend.imports.some(i=>i.user_id===actor.id&&i.source_key===sourceKey))return 0;
      backend.imports.push({user_id:actor.id,source_key:sourceKey,legacy_history:history});let count=0;
      for(const id of ids)if(!backend.progress.has(key(id))){mark(id);count++;}return count;
    },...api
  });
  vm.runInContext(source,context);
  return {trigger:key=>signals[key](),app:surfaces.app,state,backend,notice:surfaces.notice,
    async ready(){await new Promise(r=>setTimeout(r,0));},
    async click(action,category,phase){await surfaces.app.handlers.click({target:{closest:()=>({dataset:{action,category,phase},disabled:false})}});},
    input(value,id='answer'){surfaces.app.handlers.input({target:{id,value}});},
    saved(){return JSON.parse(state.get('portugues-ui-v2:'+actor.id)||'{}');}
  };
}
test('152 complete source cards and 13 full conjugations',()=>{assert.equal(cards.length,152);assert.ok(core.validCards(cards));assert.equal(cards.filter(c=>c.conjugation.length===7).length,13);});
test('100 test rounds: 20 unique cards, previous round excluded',()=>{let previous=[];for(let i=0;i<100;i++){const ids=core.selectTest(cards,previous);assert.equal(new Set(ids).size,20);assert.ok(ids.every(id=>!previous.includes(id)));previous=ids;}});
test('opens directly as fixed Adrian without login; stale local phases ignored',async()=>{
  const t=createApp({stored:{'portugues-auth-v2':'old-session','portugues-trainer-v1':JSON.stringify({phase:6})}});await t.ready();
  assert.match(t.app.innerHTML,/Deine sechs Lernphasen/);assert.ok(!/Anmeldelink|Code senden|login-form|Abmelden/.test(t.app.innerHTML));
  await t.click('category','Unregelmäßige Verben');assert.match(t.app.innerHTML,/Phase 1 \/ 6/);
  const unavailable=createApp({profile:Error('offline')});await unavailable.ready();assert.match(unavailable.app.innerHTML,/Karten gerade nicht verfügbar/);assert.ok(!unavailable.app.innerHTML.includes('Deine sechs Lernphasen'));
});
test('navigation, both examples, conjugation, direction and reload',async()=>{
  const t=createApp();await t.ready();for(const category of new Set(cards.map(c=>c.category)))assert.ok(t.app.innerHTML.includes(core.escapeHtml(category)));
  await t.click('category','Unregelmäßige Verben');await t.click('flip');assert.match(t.app.innerHTML,/Eu vou pra praia amanhã/);assert.match(t.app.innerHTML,/vocês/);
  await t.click('next');assert.equal(t.saved().session.index,1);await t.click('prev');assert.equal(t.saved().session.index,0);
  await t.click('direction');assert.equal(t.saved().direction,'pt-de');
  const reload=createApp({stored:Object.fromEntries(t.state),backend:t.backend});await reload.ready();assert.equal(reload.saved().direction,'pt-de');assert.match(reload.app.innerHTML,/Karte 1 von 13/);
});
test('two browser storage containers load the same phase; new content does not reset it',async()=>{
  const backend=fresh();backend.progress.set(userA.id+':1',{...learning.cardProgress(1,new Map()),user_id:userA.id,phase:3,next_review_at:'2030-01-01T00:00:00Z',correct_count:3});
  const safari=createApp({backend}),homescreen=createApp({backend});await Promise.all([safari.ready(),homescreen.ready()]);
  for(const t of [safari,homescreen]){await t.click('category','Unregelmäßige Verben');assert.match(t.app.innerHTML,/Phase 3 \/ 6/);}
  const before=JSON.stringify([...backend.progress]);backend.cards.push(...Array.from({length:10},(_,i)=>({...cards[0],id:1000+i,german:'Neu '+i,portuguese:'novo '+i})));
  await homescreen.click('sync');assert.equal(JSON.stringify([...backend.progress]),before);
  assert.equal(learning.cardProgress(1000,new Map()).phase,1);
  const freshBrowser=createApp({backend});await freshBrowser.ready();await freshBrowser.click('category','Unregelmäßige Verben');assert.match(freshBrowser.app.innerHTML,/Phase 3 \/ 6/);
});
test('20-question result, cloud review writes, retry after lost response does not double count',async()=>{
  const backend=fresh(),t=createApp({backend});await t.ready();await t.click('test');const ids=t.saved().session.ids;
  await t.click('right');assert.equal(t.saved().session.index,0);
  t.input('<script>alert(1)</script>');await t.click('flip');assert.ok(!t.app.innerHTML.includes('<script>alert(1)</script>'));
  backend.failAfterCommit=true;await t.click('right');assert.ok(t.saved().session.pending);assert.equal(backend.events.length,1);
  await t.click('retry-grade');assert.equal(backend.events.length,1);assert.equal(t.saved().session.index,1);
  for(let i=1;i<20;i++){await t.click('flip');await t.click(i<13?'right':'wrong');if(i>=13){t.input(practice.practiceAnswers(cards.find(c=>c.id===ids[i]))[0],'correction-answer');await t.click('check-correction');}}
  assert.equal(t.saved().session.mode,'result');assert.match(t.app.innerHTML,/65<span>%/);assert.equal(backend.events.length,20);
  await t.click('test');assert.ok(t.saved().session.ids.every(id=>!ids.includes(id)));
});
test('legacy migration requires confirmation, preserves original and existing cloud row',async()=>{
  const legacy=JSON.stringify({seen:[1,2],history:[{date:'2026-10-06',right:13,wrong:7,percent:65}]});const backend=fresh();
  backend.progress.set(userA.id+':1',{...learning.cardProgress(1,new Map()),user_id:userA.id,phase:4,correct_count:10});const before=JSON.stringify(backend.progress.get(userA.id+':1'));
  const t=createApp({stored:{'portugues-trainer-v1':legacy},backend});await t.ready();assert.match(t.app.innerHTML,/Diesen Stand übernehmen/);assert.equal(backend.imports.length,0);
  await t.click('legacy-import');assert.equal(backend.imports.length,1);assert.equal(JSON.stringify(backend.progress.get(userA.id+':1')),before);assert.equal(backend.progress.get(userA.id+':2').phase,1);assert.equal(t.state.get('portugues-trainer-v1'),legacy);
});
test('phase tiles open sorted read-only lists; sync refreshes the open phase and home summaries',async()=>{
 const backend=fresh(),now=Date.now();
 for(const [id,offset] of [[1,3],[2,-1],[3,1]])backend.progress.set(userA.id+':'+id,{...learning.cardProgress(id,new Map()),user_id:userA.id,phase:2,next_review_at:new Date(now+offset*86400000).toISOString(),last_reviewed_at:new Date(now-5*86400000).toISOString()});
 const before=JSON.stringify([...backend.progress]);const t=createApp({backend});await t.ready();
 assert.equal((t.app.innerHTML.match(/class="phase-tile"/g)||[]).length,6);assert.match(t.app.innerHTML,/Nächste Karte:/);
 await t.click('phase',undefined,'2');assert.match(t.app.innerHTML,/<h1>Phase 2<\/h1>/);assert.match(t.app.innerHTML,/3 Karten/);
 const ids=()=>[...t.app.innerHTML.matchAll(/data-card-id="(\d+)"/g)].map(m=>Number(m[1]));
 assert.deepEqual(ids(),[2,3,1]);assert.match(t.app.innerHTML,/Jetzt fällig/);assert.match(t.app.innerHTML,/Zuletzt gelernt/);
 assert.ok(t.app.innerHTML.includes(core.escapeHtml(cards[0].german)));assert.ok(t.app.innerHTML.includes(core.escapeHtml(cards[0].portuguese)));
 assert.equal(JSON.stringify([...backend.progress]),before);assert.equal(backend.events.length,0);
 // Simulate an incoming cloud/IndexedDB snapshot: one card moved and one date changed.
 backend.progress.get(userA.id+':2').phase=3;backend.progress.get(userA.id+':1').next_review_at=new Date(now-1000).toISOString();
 const changed=JSON.stringify([...backend.progress]);await t.click('sync');
 assert.match(t.app.innerHTML,/<h1>Phase 2<\/h1>/);assert.deepEqual(ids(),[1,3]);assert.match(t.app.innerHTML,/2 Karten/);
 await t.click('phase-close');assert.match(t.app.innerHTML,/Deine sechs Lernphasen/);assert.match(t.app.innerHTML,/data-phase="3"/);
 await t.click('phase',undefined,'6');assert.match(t.app.innerHTML,/keine Karten/);assert.match(t.app.innerHTML,/keine geplant/);
 assert.equal(JSON.stringify([...backend.progress]),changed);assert.equal(backend.events.length,0);
});
test('import dedup preserves accents; verb inflections and similar entries need review',()=>{
  const base={german:'Großmutter',portuguese:'avó',category:'Nomen',example_de:'Meine Großmutter.',example_pt:'Minha avó.',id:1};
  const verb={...base,id:2,german:'gehen',portuguese:'ir',verb_infinitives:['ir']};
  const report=planImport([base,verb],[{...base,german:'  GROSSMUTTER ',portuguese:'AVÓ'},{...base,german:'Großvater',portuguese:'avô'},{...verb,german:'ich gehe',portuguese:'vou'},{...base,german:'Fenster',portuguese:'janela'}]);
  assert.equal(report.duplicates.length,1);assert.equal(report.possible_duplicates.length,2);assert.equal(report.new_cards.length,1);
  assert.equal(normalize('avo\u0301'),'avó');assert.notEqual(normalize('avó'),normalize('avô'));
  const sql=insertSQL(report.new_cards);assert.match(sql,/ON CONFLICT.*DO NOTHING/s);assert.ok(!/DELETE|TRUNCATE|UPDATE|user_flashcard_progress/.test(sql));
});
test('client has no authentication dependency and uses only private same-origin API',async()=>{
  const backendSource=await readFile(new URL('../web/backend.js',import.meta.url),'utf8');
  assert.ok(!/signIn|verifyOtp|getSession|createClient|service_role|sb_secret/.test(backendSource));
  assert.match(backendSource,/credentials:'same-origin'/);assert.match(backendSource,/cache:'no-store'/);
  assert.match(backendSource,/SINGLE_USER.id/);assert.equal(SINGLE_USER.id,'00000000-0000-4000-8000-000000000000');
});
test('phase 1/2 correction blocks navigation, survives reload, accepts accents, and queues phase 1 only',async()=>{
 const t=createApp();await t.ready();await t.click('category','Unregelmäßige Verben');await t.click('flip');await t.click('wrong');
 assert.match(t.app.innerHTML,/Einmal selbst schreiben/);assert.equal(t.backend.events.length,1);
 await t.click('next');await t.click('home');await t.click('right');assert.equal(t.saved().session.index,0);assert.ok(t.saved().session.correction);
 t.input('falsch','correction-answer');await t.click('check-correction');assert.match(t.app.innerHTML,/Noch nicht ganz/);assert.equal(t.backend.events.length,1);
 const reloaded=createApp({stored:Object.fromEntries(t.state),backend:t.backend});await reloaded.ready();assert.match(reloaded.app.innerHTML,/Einmal selbst schreiben/);
 reloaded.input(' IR!!! ','correction-answer');await reloaded.click('check-correction');assert.equal(reloaded.backend.events.length,1);assert.equal(reloaded.backend.events[0].correct,false);assert.equal(reloaded.saved().session.index,1);assert.equal(reloaded.saved().session.ids[4],1);
 const phase2=fresh();phase2.progress.set(userA.id+':1',{...learning.cardProgress(1,new Map()),user_id:userA.id,phase:2});
 const b=createApp({backend:phase2});await b.ready();await b.click('category','Unregelmäßige Verben');await b.click('flip');await b.click('wrong');assert.match(b.app.innerHTML,/Einmal selbst schreiben/);b.input('ir','correction-answer');await b.click('check-correction');assert.equal(b.saved().session.ids.length,13);
});
test('overview table, compact explanations, verb roots and audio controls render without changing conjugations',async()=>{
 const {overviewCards,applicationCards}=await import('../data/grammar-update.mjs');const backend=fresh();backend.cards.push({...overviewCards[0],id:900},{...applicationCards[3],id:901});
 const t=createApp({backend});await t.ready();await t.click('category','Grammatik-Übersicht');await t.click('flip');assert.match(t.app.innerHTML,/<table class="grammar-table"/);assert.match(t.app.innerHTML,/WOHER/);assert.match(t.app.innerHTML,/speak-example/);
 await t.click('home');await t.click('category','Grammatik-Anwendung');await t.click('flip');assert.match(t.app.innerHTML,/em \+ a = na/);assert.match(t.app.innerHTML,/Verben:/);assert.match(t.app.innerHTML,/estar/);assert.ok(!t.app.innerHTML.includes('<table'));
});

test('Completed is separate from the six phases and includes only confirmed completions',async()=>{
 const backend=fresh();let a=createApp({backend});await a.ready();
 assert.match(a.app.innerHTML,/Fertig gelernt · 0 Wörter/);
 assert.equal((a.app.innerHTML.match(/data-action="phase"/g)||[]).length,6);
 await a.click('finished');assert.match(a.app.innerHTML,/Hier erscheint/);await a.click('finished-close');
 for(const card of cards.slice(0,2)){
  backend.progress.set(userA.id+':'+card.id,{...learning.cardProgress(card.id,new Map()),user_id:userA.id,phase:6,mastered_at:card===cards[0]?'2026-12-01':null});
 }
 a=createApp({backend});await a.ready();assert.match(a.app.innerHTML,/Fertig gelernt · 1 Wort/);
 await a.click('finished');assert.match(a.app.innerHTML,/gehen \/ fahren/);
 assert.ok(!a.app.innerHTML.includes('data-card-id="'+cards[1].id+'"'));
 a.input('andereswort','finished-query');assert.match(a.app.innerHTML,/Keine passenden/);
 await a.click('finished-close');assert.match(a.app.innerHTML,/Deine sechs Lernphasen/);
});

test('island entry and standalone trainer: refresh running rounds on focus, pageshow, visibility and restore',async()=>{
 const backend=fresh(),ids=backend.cards.slice(0,4).map(c=>c.id);
 for(const [i,id] of ids.entries())backend.progress.set(userA.id+':'+id,{...learning.cardProgress(id,new Map()),
  user_id:userA.id,phase:3+i,next_review_at:'2021-01-01T00:00:00Z',first_seen_at:'2020-01-01T00:00:00Z'});
 const trainer=createApp({backend}),island=createApp({backend});
 await Promise.all([trainer.ready(),island.ready()]);
 await trainer.click('due');await island.click('due');
 const abandoned=Object.fromEntries(trainer.state);
 for(const [i,signal] of ['focus','pageshow','visibilitychange','trainer-review-confirmed'].entries()){
  const [from,to]=i%2?[trainer,island]:[island,trainer];
  assert.equal(from.saved().session.ids[from.saved().session.index],ids[i]);
  await from.click('flip');await from.click(i===1?'right':'wrong');
  assert.equal(backend.events.length,i+1);
  assert.equal(backend.progress.get(userA.id+':'+ids[i]).phase,[2,5,4,5][i]);
  await to.trigger(signal);
  const current=to.saved().session;
  assert.equal(current.ids[current.index],backend.cards[i+1].id);
  assert.ok(!current.ids.includes(ids[i]));
  assert.equal(from.saved().session.ids[from.saved().session.index],backend.cards[i+1].id);
 }
 const restored=createApp({stored:abandoned,backend});await restored.ready();
 assert.deepEqual(restored.saved().session.ids,backend.cards.slice(4).map(c=>c.id));
 assert.equal(backend.events.length,4);
});

test('207 due cards open while boot refresh is blocked; later snapshot prunes the active card',async()=>{
 let release;
 const backend=fresh();
 backend.cards=[...cards,...cards.slice(0,55).map(c=>({...c,id:10000+c.id}))];
 const t=createApp({backend,holdSync:new Promise(r=>release=r)});
 await t.ready();
 assert.match(t.app.innerHTML,/207 fällige Karten/);
 const click=t.click('due');await t.ready();
 assert.equal(t.saved().session.ids.length,207);
 const id=t.saved().session.ids[0];
 backend.progress.set(userA.id+':'+id,{...learning.cardProgress(id,new Map()),user_id:userA.id,phase:5,next_review_at:'2099-12-01T00:00:00Z'});
 release();await click;await t.ready();
 assert.equal(t.saved().session.ids.length,206);
 assert.ok(!t.saved().session.ids.includes(id));
});

test('cold tab + cached start, 10 immediate answers behind a stalled POST, offline restart, exactly-once retry and focus', {timeout:8000}, async t=>{
 const {indexedDB}=await import('fake-indexeddb');
 const savedFetch=globalThis.fetch, savedNav=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 let online=true,unblock,started,releaseGet,delayed=true,uploads=0;
 const attempt=new Promise(r=>started=r),blocked=new Promise(r=>unblock=r);
 const slowGet=new Promise(r=>releaseGet=r);
 globalThis.indexedDB=indexedDB;
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{get onLine(){return online;}}});
 t.after(()=>{unblock();releaseGet();globalThis.fetch=savedFetch;if(savedNav)Object.defineProperty(globalThis,'navigator',savedNav);else delete globalThis.navigator;});
 const api=await import('../web/offline.js?batch-start');
 const db=await import('../web/offline-db.js');
 const phases=[5,6,6,1,1,2,3,4,4,5];
 const progress=cards.slice(0,10).map(({id},i)=>({...learning.cardProgress(id,new Map()),phase:phases[i],user_id:userA.id,
  first_seen_at:'2025-01-01T00:00:00Z',next_review_at:'2025-01-01T00:00:00Z'}));
 const remote={cards,progress,events:[],imports:[]};
 await db.updateLocal(s=>{s.profile=userA;s.snapshot=structuredClone(remote);});
 const observed=[];
 globalThis.fetch=async(url,options)=>{
  if(url==='/api/learning'){
   const response=Response.json(remote);
   if(delayed)await slowGet;
   return response;
  }
  assert.equal(url,'/api/sync');
  const batch=JSON.parse(options.body).changes;
  const results=batch.map(op=>{
   assert.equal('phase' in op.progress,false);
   const p=remote.progress.find(x=>x.flashcard_id===op.progress.flashcard_id);
   const duplicate=remote.events.some(e=>e.event_id===op.op_id);
   if(!duplicate){
    Object.assign(p,reviewTransition(p,op.correct,op.progress.updated_at));
    p.last_reviewed_at=p.updated_at=op.progress.updated_at;
    p.correct_count+=Number(op.correct);p.incorrect_count+=Number(!op.correct);
    remote.events.push({user_id:userA.id,event_id:op.op_id,flashcard_id:p.flashcard_id,phase_after:p.phase,correct:op.correct,reviewed_at:p.last_reviewed_at});
   }
   observed.push(op.op_id);
   return {op_id:op.op_id,outcome:duplicate?'duplicate':'applied',progress:p};
  });
  if(++uploads===1){started();await blocked;}
  return Response.json(results);
 };
 const a=createApp({api});
 const until=async predicate=>{while(!predicate())await new Promise(r=>setImmediate(r));};
 await until(()=>a.app.innerHTML.includes('fällige Karten lernen'));
 await a.click('due');
 for(let i=0;i<10;i++){
  await a.click('flip');
  await a.click([0,1,7].includes(i)?'wrong':'right');
  assert.equal(a.saved().session.index,i+1);
  if(!i)await attempt;
  if(i===5)online=false;
 }
 const s=await db.readLocal();
 assert.equal(s.outbox.length,10);
 assert.deepEqual(s.snapshot.progress.map(p=>p.phase),[4,5,6,1,1,3,4,3,5,6]);
 assert.ok(s.snapshot.progress[2].mastered_at);
 assert.equal(s.snapshot.progress[3].phase1_correct_streak,1);
 // Start a new instance offline with the old window's server ACK still missing.
 const next=await import('../web/offline.js?restart');
 const b=createApp({api:next});
 await until(()=>b.app.innerHTML.includes('Karte 1 von 142'));
 assert.equal(b.saved().session.ids[0],cards[10].id);
 online=true;delayed=false;
 await b.trigger('focus');
 assert.equal(remote.events.length,10);
 assert.equal(observed.length,11); // one retry for the already committed first ID
 assert.equal(new Set(observed).size,10);
 assert.equal((await db.readLocal()).outbox.length,0);
 unblock();releaseGet();
 await api.synchronize(true);
 assert.deepEqual((await db.readLocal()).snapshot.progress,remote.progress);
 assert.equal(remote.events.length,10);
});
