import test from 'node:test';
import assert from 'node:assert/strict';
import {indexedDB} from 'fake-indexeddb';
import {readLocal,updateLocal} from '../web/offline-db.js';
import {reviewTransition} from '../web/review-rules.js';
import {isDue} from '../web/learning.js';
import {phaseGroups,nextReviewLabel} from '../web/phase-view.js';
import {makeIndex,inspectText,distribution,storyVocabulary,tokens} from '../web/story-lexicon.js';
import {editLibrary,enqueue,localLibrary,reconcile,replay,sampleStory,emptyLibrary} from '../web/story-state.js';
import {readerView,popupView,previewView} from '../web/story-views.js';
import {dispatch,handler} from '../server/trainer-stories.js';
import {createContext,validateStory,aiRequest} from '../server/story-engine.js';
import worker from '../worker/index.js';
const uuid=()=>crypto.randomUUID();
const cards=[['falar','sprechen','Verben'],['o amigo','Freund','Nomen'],['casa','Haus','Nomen'],['ir','gehen','Unregelmäßige Verben'],['ser','sein','Unregelmäßige Verben'],['a mão','Hand','Nomen']];
const data=cards.map(([portuguese,german,category],id)=>({id:id+1,portuguese,german,category}));
const rows=new Map(data.map(c=>[c.id,{flashcard_id:c.id,phase:c.id===2?2:6}]));
const index=makeIndex(data);
test('only a due successful review OUT of 6 permanently finishes a card, keeping it visible',()=>{
 const entered=reviewTransition({phase:5},true,'2026-10-01T12:00:00Z');
 assert.equal(entered.phase,6);assert.equal(entered.mastered_at,undefined);
 assert.equal(entered.next_review_at,'2026-10-31T12:00:00.000Z');
 assert.equal(reviewTransition(entered,true,'2026-10-31T11:59:59Z').mastered_at,undefined);
 assert.equal(reviewTransition(entered,false,entered.next_review_at).phase,1);
 const done=reviewTransition(entered,true,entered.next_review_at);
 assert.equal(done.mastered_at,entered.next_review_at);
 assert.equal(isDue(done,Date.parse('2030-01-01')),false);
 assert.deepEqual(reviewTransition(done,false,'2030-01-01'),done);
 const group=phaseGroups(data.slice(0,1),new Map([[1,done]]))[5];
 assert.equal(group.entries.length,1);assert.equal(nextReviewLabel(group),'keine geplant');
});
test('live phases and morphology beat arbitrary AI status, with grammar excluded',()=>{
 const text='falar falo falava falei amigos amigas mãos nas casas pão';
 const hints=[{form:'pão',lemma:'amigo',german:'Brot'}];
 const marked=inspectText(text,hints,index,rows);
 assert.deepEqual(marked.map(w=>w.id),[1,1,1,1,2,2,6,undefined,3,undefined]);
 assert.equal(marked.at(-1).kind,'new');assert.equal(marked.at(-1).lemma,'pão');
 assert.deepEqual(distribution(marked).counts,{mastered:0,high:6,early:2,new:1});
 const small=storyVocabulary(data,rows,index);
 assert.ok(small.targets.high<75);
 assert.equal(Object.values(small.targets).reduce((a,b)=>a+b),100);
 const latest=new Map(rows);latest.set(1,{phase:6,mastered_at:'2026-04-01'});
 const doc={title:'Falar',text,words:hints,count:10};
 const read=readerView(doc,index,latest,emptyLibrary());
 assert.equal(read.tags[3].kind,'mastered');
 assert.equal((read.html.match(/data-story="word"/g)||[]).length,11);
 assert.match(popupView(read.tags.at(-1),emptyLibrary()),/Merken/);
 assert.match(popupView(read.tags[6],emptyLibrary()),/Phase 2/);
 assert.equal(inspectText('fui',[{form:'fui',lemma:'ser'}],index,rows)[0].id,5);
 assert.equal(inspectText('fui',[{form:'fui',lemma:'ir'}],index,rows)[0].id,4);
});
test('offline library is independent, survives a lost response and keeps identical story text',async()=>{
 globalThis.indexedDB=indexedDB;
 await updateLocal(s=>{s.outbox=[{op_id:'unrelated'}];});
 const before=await readLocal();
 const doc=sampleStory(),word={id:uuid(),lemma:'padaria',german:'Bäckerei'};
 await editLibrary(lib=>{
  assert.ok(enqueue(lib,'save',doc,index));
  assert.ok(enqueue(lib,'remember',word,index));
  assert.equal(enqueue(lib,'remember',{...word,lemma:'A PADARIA'},index),false);
  assert.equal(enqueue(lib,'remember',{...word,lemma:'falei'},index),false);
 });
 const reopened=await import('../web/story-state.js?reopen');
 assert.deepEqual((await reopened.localLibrary()).stories,[doc]);
 const remote=emptyLibrary(),receipts=new Set();
 let lose=true;
 const call=async p=>{
  if(p.op==='library')return structuredClone(remote);
  assert.equal(p.op,'change');
  if(!receipts.has(p.id)){replay(remote,p);receipts.add(p.id);}
  if(lose){lose=false;throw Error('offline');}
 };
 await assert.rejects(reconcile(call),/offline/);
 assert.equal((await localLibrary()).pending.length,2);
 await reconcile(call);
 assert.deepEqual(remote.stories,[doc]);assert.deepEqual(remote.words,[word]);
 await editLibrary(l=>enqueue(l,'delete',{id:doc.id},index));
 await reconcile(call);assert.equal(remote.stories.length,0);assert.deepEqual(remote.words,[word]);
 assert.deepEqual(await readLocal(),before);
});

test('private access, budget, batch creation, signed previews, editing, targeted regeneration and explicit commit',async()=>{
 const env={STORY_DEVICE_CODE:uuid(),OPENAI_API_KEY:'TEST_ONLY'};
 const words=[{id:uuid(),lemma:'padaria',german:'Bäckerei'},{id:uuid(),lemma:'cantar',german:'singen'}];
 const example=(pt,de,tense='presente')=>({pt,de,tense});
 const raw=[{...words[0],kind:'noun',portuguese:'a padaria',present:[],examples:[example('A padaria abre cedo.','Die Bäckerei öffnet früh.')]},
 {...words[1],kind:'verb',portuguese:'cantar',present:['canto','canta','cantamos','cantam'],examples:[example('Eu canto.','Ich singe.'),example('Você canta.','Du singst.'),example('Eu cantava.','Ich sang.','imperfeito')]}];
 let requests=0,confirmed=0;
 const receipts=new Set();
 const io={
  rows:async table=>({trainer_wordlist:words,trainer_stories:[],flashcards:data,user_flashcard_progress:[...rows.values()]}[table]),
  db:async (path,p)=>{
   if(path==='rpc/trainer_reserve'){if(receipts.has(p.p_id))return false;receipts.add(p.p_id);return true;}
   assert.equal(path,'rpc/trainer_confirm');confirmed++;assert.equal(p.p_cards.length,1);
   assert.equal(p.p_cards[0].examples[0].de,'Heute singe ich.');
   return {added:[{word:p.p_cards[0].id,card:12}],skipped:[]};
  },
  ask:async(key,body)=>{
   assert.equal(key,env.OPENAI_API_KEY);requests++;assert.ok(body.response_format.json_schema.strict);
   assert.ok(!JSON.stringify(body).includes('TEST_ONLY'));
   if(body.response_format.json_schema.name==='portugues_example')return example('Ela canta.','Sie singt.');
   assert.equal(JSON.parse(body.messages[1].content).items.length,2);
   return {cards:raw};
  }
 };
 let ticket='';
 const send=async payload=>dispatch(payload,ticket,k=>env[k],'worker-test',io);
 assert.equal((await handler(new Request('https://example.test'))).status,403);
 await assert.rejects(send({op:'library'}),e=>e.status===401);
 await assert.rejects(send({op:'pair',code:'wrong'}),e=>e.status===403);
 const r=await send({op:'pair',code:env.STORY_DEVICE_CODE});ticket=r.headers.get('X-Story-Device');
 assert.equal((await (await send({op:'status'})).json()).paired,true);
 const library=await (await send({op:'library'})).json();assert.equal(requests,0);
 const p={op:'cards',id:uuid(),ids:library.words.map(w=>w.id)};
 const {cards}=await (await send(p)).json();assert.equal(requests,1);assert.equal(confirmed,0);
 await assert.rejects(send(p),e=>e.status===429);
 assert.equal(requests,1);assert.deepEqual(cards.find(c=>c.id===words[1].id).conjugation.map(x=>x.pronoun),['eu','você','nós','eles']);
 assert.match(previewView({lib:{draft:{cards}},enabled:true,canImport:true}),/Alle hinzufügen · 2/);
 const card=cards.find(c=>c.id===words[1].id);const confirm={op:'confirm',id:uuid(),cards:[card]};
 await assert.rejects(send({...confirm,cards:[{...card,german:'Ersatz'}]}),/Vorschau/);
 assert.equal(confirmed,0);
 card.examples[1]=await (await send({op:'example',id:uuid(),card,index:1})).json();
 assert.equal(card.examples[1].pt,'Ela canta.');assert.equal(requests,2);
 card.examples[0]=example('Hoje eu canto.','Heute singe ich.');
 const imported=await (await send(confirm)).json();assert.equal(imported.added.length,1);
 assert.equal(confirmed,1);assert.equal(requests,2);
 env.STORY_DAILY_LIMIT='0';await assert.rejects(send({...p,id:uuid()}),e=>e.status===429);
 delete env.OPENAI_API_KEY;await assert.rejects(send({...p,id:uuid()}),e=>e.status===503);
 assert.equal(requests,2);
});
test('stories use real status pools, contain no private history and preserve texts with missing translations',()=>{
 const sample=sampleStory();
 const tagged=inspectText(sample.title+'\n'+sample.text,sample.words,index,rows);
 assert.ok(tagged.every(t=>t.german),JSON.stringify(tagged.filter(t=>!t.german)));
 const words=[...new Set(tagged.filter(t=>!t.functional&&t.lemma!=='padaria').map(t=>t.lemma))];
 const available=words.map((x,i)=>({id:i+1,portuguese:x,german:'Übersetzung',category:/[aei]r$/.test(x)?'Verben':'Nomen'}));
 const ctx=createContext(available,available.map(c=>({flashcard_id:c.id,phase:5,correct_count:20,user_id:uuid()})));
 const body=aiRequest('story',{length:100,topic:'Freunde'},ctx,'gpt-5.4-mini');
 assert.doesNotMatch(JSON.stringify(body),/user_id|correct_count/);
 assert.equal(validateStory(sample,ctx,{length:100,topic:'Freunde'}).text,sample.text);
 const partial=validateStory({...sample,text:sample.text+' Xyzzabc.'},ctx,{length:100});
 const reader=readerView(partial,ctx.index,ctx.rows,emptyLibrary());
 assert.equal(reader.tags.at(-1).german,'');
 assert.match(popupView(reader.tags.at(-1),emptyLibrary()),/Übersetzung noch nicht verfügbar/);
});
test('worker keeps device cookie HTTP-only and sends neither bearer secret nor cookie to JS',async t=>{
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.match(url,/trainer-stories$/);
  return Response.json({paired:true},{headers:{'X-Story-Device':'123.'+'b'.repeat(64)}});
 });
 const response=await worker.fetch(new Request('https://site.test/api/stories',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"op":"pair"}'}),{TRAINER_BACKEND_TOKEN:'private'});
 assert.match(response.headers.get('Set-Cookie'),/Secure; HttpOnly; SameSite=Strict/);
 assert.equal(response.headers.get('X-Story-Device'),null);
 assert.deepEqual(await response.json(),{paired:true});
});
