import {SINGLE_USER} from './config.js';
import {cardProgress} from './learning.js';
import {reviewTransition} from './review-rules.js';
export {INTERVAL_DAYS} from './review-rules.js';
export const emptyState=()=>({profile:null,snapshot:null,outbox:[],clockOffset:0,lastSync:null});
const time=value=>Date.parse(value||'')||0;
export function newer(a,b){
 const win=time(a?.updated_at)>time(b?.updated_at)?a:b;
 // A different tab or an older installed client cannot undo server-confirmed mastery.
 if(b?.mastered_at&&win===a)return {...a,mastered_at:b.mastered_at,phase:6,phase1_correct_streak:0,next_review_at:b.next_review_at};
 return win;
}
export function applyLocal(state,{id,correct,eventId,testId=null,kind='review'},now=Date.now()){
 if(!state.snapshot?.cards.some(c=>c.id===id))throw Error('Karte ist nicht offline gespeichert.');
 const previousEvent=state.snapshot.events.find(e=>e.event_id===eventId);
 const rows=new Map(state.snapshot.progress.map(p=>[p.flashcard_id,p]));
 const old=cardProgress(id,rows);
 if(previousEvent||(kind==='seen'&&old.first_seen_at))return old;
 const date=new Date(Math.max(now+state.clockOffset,time(old.updated_at)+1)).toISOString();
 const p={...old,user_id:SINGLE_USER.id,created_at:old.created_at||date,updated_at:date,first_seen_at:old.first_seen_at||date,next_review_at:old.next_review_at||date};
 if(kind==='review'){
  Object.assign(p,reviewTransition(old,correct,date));
  p.last_reviewed_at=date;p.correct_count+=Number(correct);p.incorrect_count+=Number(!correct);
  state.snapshot.events.push({user_id:SINGLE_USER.id,event_id:eventId,flashcard_id:id,correct,phase_after:p.phase,reviewed_at:date,test_id:testId});
 }
 rows.set(id,p);state.snapshot.progress=[...rows.values()];
 state.outbox.push({op_id:eventId,kind,progress:p,correct,test_id:testId});
 return p;
}
export function mergeSnapshot(state,remote){
 const rows=new Map(remote.progress.map(p=>[p.flashcard_id,p]));
 const events=new Map(remote.events.map(e=>[e.event_id,e]));
 for(const op of state.outbox){
  const p=op.progress,cloud=rows.get(p.flashcard_id);
  if(op.kind==='seen'&&cloud)rows.set(p.flashcard_id,{...cloud,first_seen_at:cloud.first_seen_at||p.first_seen_at});
  else rows.set(p.flashcard_id,cloud?newer(p,cloud):p);
  if(op.kind==='review'&&!events.has(op.op_id))events.set(op.op_id,{user_id:SINGLE_USER.id,event_id:op.op_id,flashcard_id:p.flashcard_id,correct:op.correct,phase_after:p.phase,reviewed_at:p.updated_at,test_id:op.test_id});
 }
 state.snapshot={...remote,progress:[...rows.values()],events:[...events.values()]};
 return state.snapshot;
}
export function acknowledge(state,results){
 const ids=new Set(results.map(r=>r.op_id));
 state.outbox=state.outbox.filter(op=>!ids.has(op.op_id));
 const rows=new Map(state.snapshot.progress.map(p=>[p.flashcard_id,p]));
 for(const r of results)rows.set(r.progress.flashcard_id,r.progress);
 mergeSnapshot(state,{...state.snapshot,progress:[...rows.values()]});
}
