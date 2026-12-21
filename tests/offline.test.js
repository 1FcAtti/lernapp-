import {reviewTransition} from '../web/review-rules.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {indexedDB} from 'fake-indexeddb';
import {readFile} from 'node:fs/promises';
import {SINGLE_USER} from '../web/config.js';
import {emptyState,applyLocal,mergeSnapshot,acknowledge} from '../web/offline-state.js';
import {isDue,cardProgress,completedTests} from '../web/learning.js';
const cards=JSON.parse(await readFile(new URL('../data/cards.json',import.meta.url)));
const snapshot=()=>({cards:structuredClone(cards),progress:[],events:[],imports:[]});
const fresh=()=>({...emptyState(),profile:SINGLE_USER,snapshot:snapshot()});
test('offline phase intervals, early correct answer, wrong answer, and seen-only',()=>{
 const state=fresh(),now=Date.now();
 const seen=applyLocal(state,{id:1,kind:'seen',eventId:crypto.randomUUID()},now);
 assert.equal(seen.phase,1);assert.equal(seen.correct_count,0);
 const p=applyLocal(state,{id:1,correct:true,eventId:crypto.randomUUID()},now+1000);
 assert.equal(p.phase,1);assert.equal(p.phase1_correct_streak,1);assert.equal(Date.parse(p.next_review_at)-Date.parse(p.last_reviewed_at),30*60000);
 const early=applyLocal(state,{id:1,correct:true,eventId:crypto.randomUUID()},now+2000);
 assert.equal(early.phase,1);assert.equal(early.next_review_at,p.next_review_at);
 const wrong=applyLocal(state,{id:1,correct:false,eventId:crypto.randomUUID()},now+3000);
 assert.equal(wrong.phase,1);assert.equal(isDue(wrong,now+4000),true);assert.equal(wrong.phase1_correct_streak,0);
 assert.equal(Date.parse(wrong.next_review_at)-Date.parse(wrong.last_reviewed_at),0);
 let timestamp=Date.parse(wrong.next_review_at)+1;
 for(const [phase,days] of [[1,1/48],[2,1],[3,5],[4,10],[5,15],[6,30],[6,30]]){
  const next=applyLocal(state,{id:1,correct:true,eventId:crypto.randomUUID()},timestamp);
  assert.equal(next.phase,phase);assert.equal(Date.parse(next.next_review_at)-Date.parse(next.last_reviewed_at),days*86400000);timestamp=Date.parse(next.next_review_at)+1;
 }
});
test('new cards do not touch old phases or blocked phase-1 rows; cloud wins ties',()=>{
 const state=fresh(),now=Date.now();
 const p=applyLocal(state,{id:1,correct:false,eventId:crypto.randomUUID()},now);
 const cloud={...p,phase:4,updated_at:new Date(now+1000).toISOString()};
 const remote=snapshot();remote.progress=[cloud];remote.cards.push({...cards[0],id:90001});
 mergeSnapshot(state,remote);assert.equal(state.snapshot.progress[0].phase,4);
 assert.equal(cardProgress(90001,new Map()).phase,1);assert.ok(isDue(cardProgress(90001,new Map())));
 const local=state.outbox[0];local.progress={...cloud,phase:1};mergeSnapshot(state,remote);assert.equal(state.snapshot.progress[0].phase,4);
 const blocked={...structuredClone(p),next_review_at:new Date(now+86400000).toISOString()};state.outbox=[];remote.progress=[blocked];mergeSnapshot(state,remote);assert.deepEqual(state.snapshot.progress[0],blocked);assert.ok(!isDue(blocked,now+2000));
});
test('acknowledgement never discards a review added while a sync was in flight',()=>{
 const state=fresh(),now=Date.now(),op1=crypto.randomUUID(),op2=crypto.randomUUID();
 const first=applyLocal(state,{id:1,correct:true,eventId:op1},now);
 const second=applyLocal(state,{id:1,correct:false,eventId:op2},now+1000);
 acknowledge(state,[{op_id:op1,progress:first}]);
 assert.equal(state.outbox.length,1);assert.deepEqual(state.snapshot.progress[0],second);
});
test('IndexedDB: online load → offline reviews/test → reopened database → loss/retry → sync → new content',async()=>{
 globalThis.indexedDB=indexedDB;
 let online=true,failAfterCommit=false,cloud=snapshot();const processed=new Set();let syncCalls=0;
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{get onLine(){return online;}}});
 globalThis.fetch=async(url,options)=>{
  if(!online)throw TypeError('offline');
  if(url==='/api/profile')return Response.json(SINGLE_USER);
  if(url==='/api/learning')return Response.json({...cloud,server_time:new Date().toISOString()});
  if(url==='/api/sync'){
   syncCalls++;const changes=JSON.parse(options.body).changes,results=[];
   for(const op of changes){
    let previous=cloud.progress.find(p=>p.flashcard_id===op.progress.flashcard_id);
    const eventId=op.op_id;
    assert.deepEqual(Object.keys(op.progress).sort(),['flashcard_id','updated_at','user_id']);
    assert.equal(options.keepalive,true);
    const duplicate=processed.has(eventId);
    if(!duplicate){
     const id=op.progress.flashcard_id,old=previous||cardProgress(id,new Map());
     const stamp=op.clock==='server'?new Date().toISOString():op.progress.updated_at;
     previous={...old,...op.progress,...reviewTransition(old,op.correct,stamp),last_reviewed_at:stamp,
      correct_count:old.correct_count+Number(op.correct),incorrect_count:old.incorrect_count+Number(!op.correct)};
     cloud.progress=cloud.progress.filter(p=>p.flashcard_id!==id);cloud.progress.push(previous);
     if(op.kind==='review')cloud.events.push({user_id:SINGLE_USER.id,event_id:eventId,flashcard_id:id,correct:op.correct,phase_after:previous.phase,reviewed_at:stamp,test_id:op.test_id});
     processed.add(eventId);
    }
    results.push({op_id:eventId,progress:previous,outcome:duplicate?'duplicate':'applied'});
   }
   if(failAfterCommit){failAfterCommit=false;throw TypeError('response lost');}
   return Response.json(results);
  }
  throw Error('Unexpected path '+url);
 };
 const api=await import('../web/offline.js'),db=await import('../web/offline-db.js');
 await api.synchronize(true);assert.equal((await api.openTrainer()).snapshot.cards.length,152);
 online=false;const testId=crypto.randomUUID();
 for(let i=1;i<=20;i++)await api.reviewCard(i,i<=13,crypto.randomUUID(),testId);
 await api.saveUI({session:{testId,index:19}});
 const reopened=await import('../web/offline-db.js?reopened');const persisted=await reopened.readLocal();
 assert.equal(persisted.outbox.length,20);assert.equal((await reopened.readLocal('round')).ui.session.testId,testId);assert.equal(completedTests(persisted.snapshot.events)[0].percent,65);
 assert.equal((await api.openTrainer()).profile.id,SINGLE_USER.id);assert.equal((await api.openTrainer()).snapshot.progress.length,20);
 assert.equal(cloud.progress.length,0);await api.synchronize();assert.equal(cloud.progress.length,0);
 online=true;failAfterCommit=true;await api.synchronize(true);assert.equal((await db.readLocal()).outbox.length,20);
 await api.synchronize(true);assert.equal((await db.readLocal()).outbox.length,0);assert.equal(cloud.events.length,20);assert.equal(syncCalls,2);
 assert.equal(cloud.progress.find(p=>p.flashcard_id===1).correct_count,1);
 const before=structuredClone(cloud.progress);cloud.cards.push({...cards[0],id:99999});
 await api.synchronize(true);assert.equal((await api.openTrainer()).snapshot.cards.length,153);assert.deepEqual(cloud.progress,before);
 // A second browser starts from cloud, with the same fixed profile and progress.
 await db.updateLocal(s=>Object.assign(s,emptyState()));await api.synchronize(true);
 assert.deepEqual((await api.openTrainer()).snapshot.progress,before);
 const id=cards[25].id;
 cloud.progress.push({...cardProgress(id,new Map()),phase:5,user_id:SINGLE_USER.id});
 await api.synchronize(true);
 const review=await api.reviewCard(id,false,crypto.randomUUID(),null,null);
 assert.equal(review.phase,4);assert.equal(review.pendingSync,true);
 await api.synchronize(true);
 assert.equal(cloud.events.length,21);assert.equal((await db.readLocal()).outbox.length,0);
 failAfterCommit=true;
 const retry=await api.reviewCard(id,false,crypto.randomUUID(),null,review.last_reviewed_at);
 assert.equal(retry.phase,3);assert.equal(retry.pendingSync,true);
 // Let the first (lost) response arrive before explicitly retrying it.
 for(let n=0;failAfterCommit&&n<1000;n++)await new Promise(r=>setImmediate(r));
 assert.equal(failAfterCommit,false);
 assert.equal((await db.readLocal()).outbox.length,1);
 await api.synchronize(true);
 assert.equal(cloud.events.length,22);assert.equal(cloud.progress.at(-1).phase,3);
 assert.equal((await db.readLocal()).outbox.length,0);
});

test('stale tab cannot append a second answer to another tab’s pending review',()=>{
 const state=fresh(),now=Date.now();
 state.snapshot.progress=[{...cardProgress(1,new Map()),phase:5,user_id:SINGLE_USER.id}];
 const first=applyLocal(state,{id:1,correct:false,eventId:crypto.randomUUID(),expected:null},now);
 const second=applyLocal(state,{id:1,correct:false,eventId:crypto.randomUUID(),expected:null},now+1000);
 assert.equal(first.phase,4);assert.equal(second.outcome,'stale');assert.equal(second.phase,4);
 assert.equal(state.outbox.length,1);assert.equal(state.snapshot.events.length,1);
});
