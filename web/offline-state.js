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
export function applyLocal(state,{id,correct,eventId,testId=null,kind='review',expected},now=Date.now()){
 if(!state.snapshot?.cards.some(c=>c.id===id))throw Error('Karte ist nicht offline gespeichert.');
 const previousEvent=state.snapshot.events.find(e=>e.event_id===eventId);
 const rows=new Map(state.snapshot.progress.map(p=>[p.flashcard_id,p]));
 const old=cardProgress(id,rows);
 if(previousEvent||state.outbox.some(o=>o.op_id===eventId)||(kind==='seen'&&old.first_seen_at))return old;
 // A different tab may already have rated the card shown on this screen.
 // Compare instants (ISO Z vs PostgreSQL +00:00) before creating another intent.
 if(kind==='review'&&expected!==undefined&&time(expected)!==time(old.last_reviewed_at))
  return {...old,outcome:'stale'};
 const date=new Date(Math.max(now+state.clockOffset,time(old.last_reviewed_at)+1)).toISOString();
 const parent=kind==='review'&&[...state.outbox].reverse().find(o=>o.kind==='review'&&o.progress.flashcard_id===id);
 const base=kind!=='review'?{}:parent?{parent_id:parent.op_id}:{base_reviewed_at:expected===undefined?old.last_reviewed_at??null:expected};
 const op={op_id:eventId,kind,correct,test_id:testId,...base,progress:{user_id:SINGLE_USER.id,flashcard_id:id,updated_at:date}};
 state.outbox.push(op);
 // The provisional row, event and intent share one durable transaction.
 return project(state,op);
}
function project(state,op){
 const {kind,correct,test_id:testId,op_id:eventId,progress:{flashcard_id:id,updated_at:date}}=op;
 const rows=new Map(state.snapshot.progress.map(p=>[p.flashcard_id,p])),old=cardProgress(id,rows);
 const p={...old,user_id:SINGLE_USER.id,created_at:old.created_at||date,updated_at:date,first_seen_at:old.first_seen_at||date,next_review_at:old.next_review_at||date};
 if(kind==='review'){
  Object.assign(p,reviewTransition(old,correct,date));
  p.last_reviewed_at=date;p.correct_count+=Number(correct);p.incorrect_count+=Number(!correct);
  state.snapshot.events.push({user_id:SINGLE_USER.id,event_id:eventId,flashcard_id:id,correct,phase_after:p.phase,reviewed_at:date,test_id:testId});
 }
 rows.set(id,p);state.snapshot.progress=[...rows.values()];
 op.progress=p;delete op.deferred;
 return p;
}
// Recover queued intents if connectivity failed (including a restart offline).
export function offlinePreview(state){
 for(const op of state.outbox)if(op.deferred)project(state,op);
 return state.snapshot;
}
export function mergeSnapshot(state,remote){
 const rows=new Map(remote.progress.map(p=>[p.flashcard_id,p]));
 const events=new Map(remote.events.map(e=>[e.event_id,e]));
 for(const op of state.outbox){
  if(op.deferred)continue;
  const p=op.progress,cloud=rows.get(p.flashcard_id);
  if(op.kind==='seen'&&cloud)rows.set(p.flashcard_id,{...cloud,first_seen_at:cloud.first_seen_at||p.first_seen_at});
  else if(op.parent_id&&events.has(op.parent_id)&&events.get(op.parent_id).reviewed_at===cloud?.last_reviewed_at)
   rows.set(p.flashcard_id,p);
  else rows.set(p.flashcard_id,cloud?newer(p,cloud):p);
  if(op.kind==='review'&&!events.has(op.op_id))events.set(op.op_id,{user_id:SINGLE_USER.id,event_id:op.op_id,flashcard_id:p.flashcard_id,correct:op.correct,phase_after:p.phase,reviewed_at:p.updated_at,test_id:op.test_id});
 }
 state.snapshot={...remote,progress:[...rows.values()],events:[...events.values()]};
 return state.snapshot;
}
export function acknowledge(state,results){
 const queued=new Map(state.outbox.map(op=>[op.op_id,op]));
 // An earlier acknowledgement in another tab wins over a late response.
 results=results.filter(r=>queued.has(r.op_id));
 if(!results.length)return;
 state.revision=(state.revision||0)+1;
 const ids=new Set(results.map(r=>r.op_id));
 state.outbox=state.outbox.filter(op=>!ids.has(op.op_id));
 const rows=new Map(state.snapshot.progress.map(p=>[p.flashcard_id,p]));
 const events=new Map(state.snapshot.events.map(e=>[e.event_id,e]));
 for(const r of results){
  const p=r.progress,op=queued.get(r.op_id);
  rows.set(p.flashcard_id,p);
  if(op.kind!=='review')continue;
  if(r.outcome==='stale')events.delete(r.op_id);
  else if(r.outcome!=='duplicate'||!events.has(r.op_id))events.set(r.op_id,{
    user_id:p.user_id,event_id:r.op_id,flashcard_id:p.flashcard_id,correct:op.correct,
    phase_after:p.phase,reviewed_at:p.last_reviewed_at,test_id:op.test_id});
 }
 state.snapshot.events=[...events.values()];
 mergeSnapshot(state,{...state.snapshot,progress:[...rows.values()]});
}
