import test from 'node:test';
import assert from 'node:assert/strict';
import {indexedDB} from 'fake-indexeddb';
import {normalizeAnswer,matchesAnswer,practiceAnswers,finishLearningReview} from '../web/practice.js';
import {choosePortugueseVoice,speakPortuguese} from '../web/speech.js';
import {applyLocal,emptyState,mergeSnapshot} from '../web/offline-state.js';
import {reviewTransition,PHASE1_PAUSE} from '../web/review-rules.js';
import {cardProgress,isDue} from '../web/learning.js';
import {candidates,normalCards,applicationCards,overviewCards,targetedUpdates} from '../data/grammar-update.mjs';
import {grammarPlan,grammarSQL} from '../scripts/grammar-import.mjs';
import {SINGLE_USER} from '../web/config.js';
const baseline=()=>cardProgress(1,new Map());
test('phase 1: wrong now; first correct 30m; early correct cannot bypass; second due correct phase 2 tomorrow',()=>{
 const now=Date.now(),iso=n=>new Date(n).toISOString();let p=baseline();
 p={...p,...reviewTransition(p,false,iso(now))};assert.equal(p.phase,1);assert.ok(isDue(p,now));
 p={...p,...reviewTransition(p,true,iso(now+1000))};assert.equal(p.phase1_correct_streak,1);assert.equal(p.phase,1);assert.equal(Date.parse(p.next_review_at),now+1000+PHASE1_PAUSE);
 const before=structuredClone(p);p={...p,...reviewTransition(p,true,iso(now+2000))};assert.deepEqual(p,before);
 const reset=reviewTransition(p,false,iso(now+3000));assert.equal(reset.phase1_correct_streak,0);assert.ok(isDue(reset,now+3000));
 p={...p,...reviewTransition(p,true,p.next_review_at)};assert.equal(p.phase,2);assert.equal(p.phase1_correct_streak,0);assert.equal(Date.parse(p.next_review_at),now+1000+PHASE1_PAUSE+86400000);
 const wrongPhase2=reviewTransition(p,false,iso(now+PHASE1_PAUSE+2000));assert.equal(wrongPhase2.phase,1);assert.equal(Date.parse(wrongPhase2.next_review_at),now+PHASE1_PAUSE+2000+86400000);
});
test('wrong phase 1 reappears after 3 cards; single card pauses; per-attempt state survives serialization',()=>{
 const s={ids:[1,2,3,4,5,6],index:0,reviewedSteps:[]};finishLearningReview(s,1,false,1,1000);
 assert.deepEqual(s.ids,[1,2,3,4,1,5,6]);assert.deepEqual(s.reviewedSteps,[0]);
 const restored=JSON.parse(JSON.stringify(s));restored.index=4;finishLearningReview(restored,1,true,1);assert.deepEqual(restored.reviewedSteps,[0,4]);
 const only={ids:[7],index:0};finishLearningReview(only,7,false,1,1000);assert.equal(only.retrySteps[1],61000);
});
test('typing: accents, case, apostrophes, punctuation, optional Eu; no wrong words or partial sentences',()=>{
 const c=normalCards[0];assert.ok(matchesAnswer('EU TO COM FOME!!!',c));assert.ok(matchesAnswer('  tô  com FOME ',c));assert.ok(matchesAnswer('Eu estou com fome.',c));assert.ok(!matchesAnswer('tô com sede',c));assert.ok(!matchesAnswer('fome',c));
 assert.equal(normalizeAnswer('D’água'),normalizeAnswer("d'agua"));
 assert.ok(matchesAnswer('voce vai comigo',{portuguese:'Você vai comigo?'}));assert.ok(matchesAnswer('eu nao entendo isso',applicationCards.find(c=>c.portuguese==='Eu não entendo isso.')));
 assert.ok(matchesAnswer('cansada',{portuguese:'cansado / cansada',example_pt:'Eu tô cansado hoje.'}));
 assert.ok(matchesAnswer('vou pra farmacia',applicationCards.find(c=>c.portuguese==='Vou à farmácia.')));
 for(const c of candidates)assert.ok(matchesAnswer(practiceAnswers(c)[0],c),c.german);
 assert.ok(!matchesAnswer('Eu esse mercado',applicationCards.find(c=>c.portuguese==='esse mercado')));
});
test('native speech selects Brazilian voice; offline never calls remote voice, errors visible',()=>{
 const br={lang:'pt-BR',localService:true},pt={lang:'pt-PT',localService:true},remote={lang:'pt-BR',localService:false};
 assert.equal(choosePortugueseVoice([pt,remote,br]),br);assert.equal(choosePortugueseVoice([remote,pt],true),pt);assert.equal(choosePortugueseVoice([remote],true),null);
 let spoken,error;Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:false}});
 globalThis.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};
 globalThis.speechSynthesis={getVoices:()=>[br],cancel(){},speak(u){spoken=u;}};
 assert.equal(speakPortuguese('(Eu) tô com fome.',e=>error=e),true);assert.equal(spoken.lang,'pt-BR');assert.equal(spoken.text,'Eu tô com fome.');
 globalThis.speechSynthesis.getVoices=()=>[remote];spoken=null;assert.equal(speakPortuguese('teste',e=>error=e),false);assert.equal(spoken,null);assert.match(error,/Offline/);
 delete globalThis.speechSynthesis;delete globalThis.SpeechSynthesisUtterance;
});
test('real IndexedDB contract: new timer and unfinished typing survive reopening; stale cloud cannot replace pending timer',async()=>{
 globalThis.indexedDB=indexedDB;
 const db=await import('../web/offline-db.js');const now=Date.now();
 await db.updateLocal(s=>Object.assign(s,{...emptyState(),profile:SINGLE_USER,snapshot:{cards:[{...normalCards[0],id:1}],progress:[],events:[],imports:[]}}));
 const p=await db.updateLocal(s=>applyLocal(s,{id:1,correct:true,eventId:crypto.randomUUID()},now));
 await db.updateLocal(s=>{s.ui={session:{mode:'learn',ids:[1],index:0,correction:{id:1,phaseBefore:1,draft:'Eu tô'}}};});
 const reopened=await import('../web/offline-db.js?learning-update');const saved=await reopened.readLocal();assert.equal(saved.snapshot.progress[0].phase1_correct_streak,1);assert.equal(saved.snapshot.progress[0].next_review_at,p.next_review_at);assert.equal(saved.ui.session.correction.draft,'Eu tô');
 mergeSnapshot(saved,{...saved.snapshot,progress:[{...p,phase1_correct_streak:0,updated_at:new Date(now-1000).toISOString()}]});assert.equal(saved.snapshot.progress[0].phase1_correct_streak,1);
});
test('70 curated cards: no duplicate prompts/pairs; compact overview tables, explicit typo-free targets',()=>{
 assert.equal(normalCards.length,15);assert.equal(applicationCards.length,46);assert.equal(overviewCards.length,9);
 assert.equal(new Set(candidates.map(c=>c.german+'|'+c.portuguese)).size,candidates.length);
 for(const c of overviewCards){assert.equal(c.category,'Grammatik-Übersicht');assert.ok(c.learning_content.table.rows.length<=7);assert.ok(c.learning_content.practice_answer);}
 for(const c of applicationCards)assert.ok(c.learning_content.rule);
 assert.ok(!candidates.some(c=>c.portuguese==='Eu vou pra você.'));
 assert.equal(targetedUpdates.find(u=>u.id===47).patch.example_pt,'(Eu) tô com fome.');
 const existing=targetedUpdates.map(u=>({id:u.id,portuguese:u.expected_portuguese,german:String(u.id),verb_infinitives:[]}));
 const first=grammarPlan(existing);assert.equal(first.inserted.length,70);
 const again=grammarPlan([...existing,...candidates.map((c,i)=>({...c,id:1000+i}))]);assert.equal(again.inserted.length,0);assert.equal(again.duplicates.length,70);
 const sql=grammarSQL(first);assert.ok(!/DELETE|TRUNCATE/.test(sql));assert.ok(!/(INSERT INTO|UPDATE) public.user_flashcard_progress/.test(sql));
});
