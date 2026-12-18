import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectText,distribution,tokens} from '../web/story-lexicon.js';
import {createContext,aiRequest,validateStory} from '../server/story-engine.js';
import {dispatch,parseCompletion,usageMetrics} from '../server/trainer-stories.js';
import {emptyLibrary} from '../web/story-state.js';
import {readerView,popupView} from '../web/story-views.js';
import {applyLocal,acknowledge,mergeSnapshot,emptyState} from '../web/offline-state.js';
import {completedCards} from '../web/phase-view.js';

const id=()=>crypto.randomUUID();
const lemma=n=>'voc'+String.fromCharCode(97+Math.floor(n/26),97+n%26);
function fixture(m,h=180,e=75){
 const cards=Array.from({length:m+h+e},(_,i)=>({id:i+1,german:'Wort '+i,portuguese:lemma(i),category:'Nomen'}));
 const rows=cards.map((c,i)=>({flashcard_id:c.id,phase:i<m?6:i<m+h?4:2,mastered_at:i<m?'2026-03-01':null}));
 return {cards,rows,ctx:createContext(cards,rows)};
}
const levels=['easy','medium','hard'];
for(const [mastered,stage,minimum] of [[0,1,0],[30,1,0],[49,1,0],[50,2,30],[60,2,30],[149,2,30],[150,3,45],[160,3,45]]){
 test('Distinct vocabulary at '+mastered+' mastered • three levels and prompt targets',()=>{
  const {ctx}=fixture(mastered);
  assert.equal(ctx.vocab.stage,stage);
  for(const [i,difficulty] of levels.entries()){
   const req=aiRequest('story',{length:350,difficulty,topic:'Reisen'},ctx,'gpt-5.4-mini');
   const goal={mastered:minimum,high:75-10*i-minimum,early:15,new:10+10*i};
   assert.ok(req.messages[0].content.includes(JSON.stringify(goal)));
   const v=JSON.parse(req.messages[1].content).vocabulary;
   assert.equal(new Set([...v.high,...v.mastered,...v.early]).size,mastered+255);
   assert.equal(v.mastered.length,stage===1?0:mastered);
   assert.equal(v.high.length,180+(stage===1?mastered:0));
  }
 });
}
test('Duplicate words and conjugation cards never move the level; shortages redistribute',()=>{
 const {cards,rows}=fixture(49,25);
 for(const [k,info] of [[500,{portuguese:'o '+lemma(0)}],[501,{portuguese:'X',learning_content:{kind:'past-verb',infinitive:lemma(1)}}]]){
  cards.push({...cards[0],...info,id:k});rows.push({...rows[0],flashcard_id:k});
 }
 const ctx=createContext(cards,rows);
 assert.equal(ctx.vocab.pools.mastered.length,49);assert.equal(ctx.vocab.stage,1);
 assert.ok(ctx.vocab.targets.high<75&&ctx.vocab.targets.early>15);
 assert.equal(ctx.vocab.targets.new,10);
 assert.deepEqual(fixture(60,0,150).ctx.vocab.targets,{mastered:45,high:0,early:45,new:10});
 assert.deepEqual(fixture(0,130,0).ctx.vocab.targets,{mastered:0,high:90,early:0,new:10});
 assert.equal(fixture(0,0,150).ctx.vocab.targets.early,90);
});
const content=[['a casa','Haus','Nomen'],['falar','sprechen','Verben'],['azul','blau','Adjektive & Beschreibungen'],['chegar','ankommen','Verben'],['o pão','Brot','Nomen'],['começar','anfangen','Verben'],['o guarda-chuva','Regenschirm','Nomen']];
const cards=content.map(([portuguese,german,category],n)=>({id:n+1,portuguese,german,category}));
const progress=cards.map(c=>({flashcard_id:c.id,phase:c.id===3?6:c.id===2?3:5,mastered_at:c.id===3?'2026-02-03':null}));
const ctx=createContext(cards,progress);
function mockStory(n){
 const sentence=[...Array(100-n).fill('a casa'),...Array(n).fill('na padaria')].join(', ')+'.';
 return {title:'A casa',text:sentence,words:[{form:'padaria',lemma:'padaria',german:'Bäckerei'}]};
}
for(const [i,level] of levels.entries()){
 test(level+' • token occurrences, functional words and tolerant validation',()=>{
  for(const extra of [0,2,4,6,15]){
   const share=(i+1)*10+extra,source=mockStory(share);
   const doc=validateStory(source,ctx,{difficulty:level,length:200});
   assert.equal(doc.text,source.text);assert.equal(doc.newPercent,share);
   const view=readerView(doc,ctx.index,ctx.rows,emptyLibrary());
   assert.equal(view.tags.length,tokens(doc.text).length+2);
   assert.equal((view.html.match(/data-story="word"/g)||[]).length,view.tags.length);
   assert.equal(view.html.includes('mehr neue Wörter als geplant'),extra===15);
  }
 });
}
test('Morphology, articles, declensions, exact phases and popup fallback',()=>{
 const text='Falo falava falei falávamos falei-lhe cheguei comecei nas casas pães azuis guarda-chuvas padaria';
 const words=inspectText(text,[],ctx.index,ctx.rows);
 assert.deepEqual(words.map(w=>w.id),[2,2,2,2,2,4,6,undefined,1,5,3,7,undefined]);
 assert.equal(distribution(words).total,12);
 assert.match(popupView(words[0],emptyLibrary()),/Phase 3/);
 assert.match(popupView(words[10],emptyLibrary()),/Abgeschlossen/);
 assert.match(popupView(words.at(-1),emptyLibrary()),/Übersetzung noch nicht verfügbar/);
 const story=readerView({title:'Azul',text,words:[]},ctx.index,ctx.rows,emptyLibrary());
 for(const c of ['high','early','mastered','new'])assert.match(story.html,new RegExp('s-token c-'+c));
 assert.throws(()=>validateStory({text:' '},ctx,{length:100}),/lesbare/);
 const partial=validateStory({text:'Eu falei com ele ontem na casa azul da cidade.'},ctx,{length:100});
 assert.equal(partial.words.find(w=>w.form==='falei').german,'sprechen');
});

test('One generation only, no charge on a partial save, reopen or duplicate request',async()=>{
 const code=id(),env=k=>({STORY_DEVICE_CODE:code,OPENAI_API_KEY:'placeholder'})[k];
 let requests=0,ticket,stored;
 const receipts=new Set();
 const io={
  rows:async t=>({flashcards:cards,user_flashcard_progress:progress,trainer_stories:stored?[{document:stored}]:[],trainer_wordlist:[]}[t]),
  db:async(path,p)=>{
   if(path==='rpc/trainer_reserve'){if(receipts.has(p.p_id))return false;receipts.add(p.p_id);return true;}
   assert.equal(path,'rpc/trainer_change');assert.equal(p.p_kind,'save');stored=p.p_item;return {id:stored.id};
  },
  ask:async(key,body)=>{requests++;assert.match(body.messages[0].content,/Mais desafiador/);return {...mockStory(40),words:[]};}
 };
 const send=p=>dispatch(p,ticket,env,'test',io);
 ticket=(await send({op:'pair',code})).headers.get('X-Story-Device');
 const req={op:'story',id:id(),topic:'Freizeit',length:200,difficulty:'hard'};
 const doc=await (await send(req)).json();assert.equal(requests,1);
 assert.equal(doc.difficulty,'hard');assert.equal(doc.newPercent,40);
 await assert.rejects(send(req),e=>e.status===429);
 await send({op:'change',id:id(),kind:'save',item:doc});
 const data=await (await send({op:'library'})).json();
 assert.equal(data.stories[0].text,doc.text);
 assert.equal(data.stories[0].difficulty,'hard');
 const view=readerView(data.stories[0],ctx.index,ctx.rows,data);
 assert.match(popupView(view.tags.at(-1),data),/Übersetzung noch nicht verfügbar/);
 assert.equal(requests,1);
});
test('Only aggregate token counts and estimated USD are logged, no model content',()=>{
 assert.deepEqual(usageMetrics('gpt-5.4-mini',{prompt_tokens:1000,completion_tokens:1000,prompt_tokens_details:{cached_tokens:100}}),
 {event:'trainer_story_usage',input:1000,output:1000,cached:100,estimated_usd:.0051825});
 assert.equal(usageMetrics('different',{prompt_tokens:1,completion_tokens:1}).estimated_usd,null);
 const req=aiRequest('story',{length:100,topic:'Zufall'},ctx,'gpt-5.4-mini');
 const cut=JSON.stringify(mockStory(15)).split('"words":')[0]+'"words":[';
 const rescued=parseCompletion({choices:[{finish_reason:'length',message:{content:cut}}]},req);
 assert.equal(rescued.text,mockStory(15).text);
 assert.throws(()=>parseCompletion({choices:[{finish_reason:'content_filter',message:{content:cut}}]},req));
});
test('Mastery persists through offline restart, merge and acknowledgment; search stays read-only',()=>{
 const due=Date.parse('2026-12-01T10:00:00Z');
 const initial={...progress[1],phase:6,correct_count:5,incorrect_count:1,next_review_at:new Date(due).toISOString()};
 const state={...emptyState(),snapshot:{cards,progress:[initial],events:[],imports:[]}};
 const op=id();const finished=applyLocal(state,{id:2,eventId:op,correct:true},due+10);
 assert.equal(finished.mastered_at,finished.updated_at);assert.equal(finished.correct_count,6);
 const restored=structuredClone(state);
 mergeSnapshot(restored,{cards,progress:[initial],events:[],imports:[]});
 assert.equal(restored.snapshot.progress[0].mastered_at,finished.mastered_at);
 acknowledge(restored,[{op_id:op,progress:finished}]);
 const before=structuredClone(restored);
 const rows=new Map([[2,restored.snapshot.progress[0]],[3,progress[2]],[1,{phase:6}]]);
 assert.deepEqual(completedCards(cards,rows,'Verben','Sprech').map(c=>c.id),[2]);
 assert.deepEqual(completedCards(cards,rows,'Adjektive','azul').map(c=>c.id),[3]);
 assert.equal(completedCards(cards,rows,'Nomen').length,0);
 assert.equal(completedCards(cards,rows).length,2);assert.deepEqual(restored,before);
});
