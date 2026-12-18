import test from 'node:test';
import assert from 'node:assert/strict';
import {phaseGroups,reviewTime,nextReviewLabel} from '../web/phase-view.js';
import {emptyState,applyLocal,mergeSnapshot} from '../web/offline-state.js';
import {SINGLE_USER} from '../web/config.js';
process.env.TZ='America/Sao_Paulo';
const now=Date.parse('2026-10-09T06:00:00-03:00');
const cards=Array.from({length:7},(_,i)=>({id:i+1,german:'Wort '+(i+1),portuguese:'palavra '+(i+1)}));
const p=(id,phase,date)=>({flashcard_id:id,user_id:SINGLE_USER.id,phase,next_review_at:date,last_reviewed_at:null,first_seen_at:null,correct_count:0,incorrect_count:0});
test('phase 1/2 earliest timestamps, due-first sorting, stable ties and no mutations',()=>{
 const rows=new Map([
  [1,p(1,1,'2026-10-09T18:30:00-03:00')],[2,p(2,1,'2026-10-10T09:00:00-03:00')],
  [3,p(3,2,'2026-10-12T08:00:00-03:00')],[4,p(4,2,'2026-10-10T09:20:00-03:00')],
  [5,p(5,2,'2026-10-08T09:20:00-03:00')],[6,p(6,2,'2026-10-10T09:20:00-03:00')]
 ]);
 const before=JSON.stringify({cards,rows:[...rows]});
 let groups=phaseGroups(cards.slice(0,6),rows,now);
 assert.equal(nextReviewLabel(groups[0],now),'heute, 18:30');
 assert.equal(groups[1].nextReviewAt,Date.parse(rows.get(5).next_review_at));assert.equal(nextReviewLabel(groups[1],now),'jetzt fällig');
 assert.deepEqual(groups[1].entries.map(e=>e.card.id),[5,4,6,3]);
 groups=phaseGroups(cards.filter(c=>c.id!==5),rows,now);
 assert.equal(nextReviewLabel(groups[1],now),'morgen, 09:20');
 assert.equal(groups[0].dueCount,1);assert.equal(groups[0].entries[0].card.id,7);assert.equal(nextReviewLabel(groups[0],now),'jetzt fällig');
 assert.equal(nextReviewLabel(groups[5],now),'keine geplant');
 assert.equal(JSON.stringify({cards,rows:[...rows]}),before);
});
test('relative labels use local calendar days, including midnight, year change and DST',()=>{
 assert.equal(reviewTime('2026-10-10T02:30:00Z',now),'heute, 23:30');
 assert.equal(reviewTime('2026-10-10T03:30:00Z',now),'morgen, 00:30');
 assert.match(reviewTime('2026-10-12T11:00:00Z',now),/12\. Okt\., 08:00/);
 assert.match(reviewTime('2027-01-04T11:00:00Z',now),/2027/);
 assert.equal(reviewTime(null,now),'sofort verfügbar');
 process.env.TZ='Europe/Berlin';
 assert.equal(reviewTime('2026-10-26T00:30:00+01:00',Date.parse('2026-10-25T00:15:00+02:00')),'morgen, 00:30');
 process.env.TZ='America/Sao_Paulo';
});
test('offline snapshot and local reviews feed the same display; cloud merge updates lists',()=>{
 const state={...emptyState(),profile:SINGLE_USER,snapshot:{cards,progress:[p(1,2,'2026-10-10T12:00:00Z')],events:[],imports:[]}};
 const offline=JSON.parse(JSON.stringify(state));
 let groups=phaseGroups(offline.snapshot.cards,new Map(offline.snapshot.progress.map(p=>[p.flashcard_id,p])),now);
 assert.equal(groups[1].entries.length,1);assert.equal(nextReviewLabel(groups[1],now),'morgen, 09:00');
 applyLocal(offline,{id:2,correct:false,eventId:crypto.randomUUID()},now);
 const row=offline.snapshot.progress.find(p=>p.flashcard_id===2);
 groups=phaseGroups(cards,new Map(offline.snapshot.progress.map(p=>[p.flashcard_id,p])),now);
 assert.equal(groups[0].entries.find(e=>e.card.id===2).reviewAt,Date.parse(row.next_review_at));
 const remote={...state.snapshot,progress:[p(1,3,'2026-10-12T12:00:00Z')]};mergeSnapshot(offline,remote);
 groups=phaseGroups(cards,new Map(offline.snapshot.progress.map(p=>[p.flashcard_id,p])),now);
 assert.equal(groups[1].entries.length,0);assert.equal(groups[2].entries.length,1);assert.equal(groups[0].entries.find(e=>e.card.id===2).reviewAt,Date.parse(row.next_review_at));
});
