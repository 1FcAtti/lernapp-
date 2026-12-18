import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pastCardHtml} from '../web/past-card.js';
import {matchesAnswer,normalizeAnswer} from '../web/practice.js';
import {validCards} from '../web/core.js';
import {emptyState,mergeSnapshot} from '../web/offline-state.js';
const cards=JSON.parse(readFileSync(new URL('../data/past-extension.json',import.meta.url))).map((c,i)=>({...c,id:1000+i}));
test('19 additions: tense-aware identity, 17 four-form verbs, one combined Imperfeito rule and one comparison',()=>{
 assert.equal(cards.length,19);assert(validCards(cards));
 const verbs=cards.filter(c=>c.learning_content.kind==='past-verb');assert.equal(verbs.length,17);
 assert.equal(new Set(verbs.map(c=>c.learning_content.tense+':'+c.learning_content.infinitive)).size,17);
 assert.equal(verbs.filter(c=>c.learning_content.tense==='perfeito').length,5);
 for(const c of verbs){
  const l=c.learning_content;
  assert.deepEqual(l.past.map(r=>r[0]),['eu','você','nós','eles']);
  assert.equal(l.present_full.length,6);
  assert(matchesAnswer(normalizeAnswer(c.portuguese).toUpperCase(),c));
  assert(!matchesAnswer(l.past.slice(0,3).map(r=>r.join(' ')).join(' · '),c));
  assert(!matchesAnswer(c.portuguese.replace(/eles .+$/,'a gente '+l.past[1][1]),c));
  assert(!matchesAnswer(c.portuguese.replace(l.past[3][1],'banana'),c));
  const front=pastCardHtml(c,false),back=pastCardHtml(c,true);
  assert(!front.includes('Übersetze'));assert(front.includes('ich · du · wir · sie'));
  assert(!back.includes('undefined'));assert(back.includes(l.tense==='imperfeito'?'Pretérito Imperfeito':'Pretérito Perfeito'));
  assert(back.includes('<details class="grammar-explanation past-present">'));
  assert(!back.includes('<details open'));assert(back.indexOf('past-primary')<back.indexOf('past-present'));
 }
 assert.deepEqual(cards[17].learning_content.table.headers,['Typ / Beispiel','eu','você','nós','eles']);
});
test('new offline snapshot includes Imperfeito while retaining existing phase, timer, streak and counters',()=>{
 const progress=[{flashcard_id:386,phase:4,next_review_at:'2026-11-05T10:00:00Z',correct_count:9,incorrect_count:3,phase1_correct_streak:0,updated_at:'2026-10-29T10:00:00Z'}];
 const before=structuredClone(progress),s=emptyState();s.snapshot={cards:[{id:386}],progress,events:[]};
 mergeSnapshot(s,{cards:[{id:386},...cards],progress:[...progress,...cards.map(c=>({flashcard_id:c.id,phase:1,next_review_at:'2026-10-29T10:00:00Z'}))],events:[]});
 const restored=JSON.parse(JSON.stringify(s));
 assert.deepEqual(restored.snapshot.progress[0],before[0]);assert.equal(restored.snapshot.cards.length,20);
 assert(restored.snapshot.progress.slice(1).every(p=>p.phase===1));
});
