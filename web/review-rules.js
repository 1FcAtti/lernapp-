import {isDue} from './learning.js';
export const INTERVAL_DAYS=[1,2,5,10,15,30];
export const PHASE1_PAUSE=30*60*1000;
// Local preview while the queue drains. Supabase computes each transition from its locked row.
export function reviewTransition(old,correct,date){
 const now=Date.parse(date),due=isDue(old,now);
 let phase=old.phase,next_review_at=old.next_review_at,phase1_correct_streak=old.phase1_correct_streak||0;
 // Voluntary extra practice still records counts and history, never an artificial phase 7.
 if(old.mastered_at)return {phase:6,next_review_at,phase1_correct_streak:0,mastered_at:old.mastered_at};
 if(old.phase===1){
  if(!correct){phase1_correct_streak=0;next_review_at=date;}
  else if(due){
   if(phase1_correct_streak===1){phase=2;phase1_correct_streak=0;next_review_at=new Date(now+86400000).toISOString();}
   else{phase1_correct_streak=1;next_review_at=new Date(now+PHASE1_PAUSE).toISOString();}
  }
 }else{
  phase=correct?(due?Math.min(old.phase+1,6):old.phase):Math.max(1,old.phase-1);
  phase1_correct_streak=0;
  if(!correct||due)next_review_at=new Date(now+INTERVAL_DAYS[phase-1]*86400000).toISOString();
 }
 return {phase,next_review_at,phase1_correct_streak,...(old.phase===6&&correct&&due?{mastered_at:date}:{})};
}
