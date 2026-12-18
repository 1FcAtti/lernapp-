// Only the input check is accent-insensitive; stored Portuguese keeps its accents.
export function normalizeAnswer(value){
 return String(value).normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('pt-BR')
  .replace(/['’‘ʼ`´]/g,'').replace(/[\p{P}\p{S}]/gu,' ').replace(/\s+/g,' ').trim();
}
export function practiceAnswers(card){
 const content=card.learning_content||{};
 const base=content.practice_answer?[content.practice_answer]:[card.portuguese];
 return [...base,...(content.answers||[])].flatMap(value=>{
  // Explicit slash alternatives and optional parenthesized pronouns, not fuzzy words.
  return String(value).split(/\s*\/\s*/).flatMap(v=>[v.replace(/[()]/g,''),v.replace(/\([^)]*\)/g,'')]);
 }).map(v=>v.trim()).filter(Boolean);
}
export function matchesAnswer(value,card){const n=normalizeAnswer(value);return !!n&&practiceAnswers(card).some(a=>normalizeAnswer(a)===n);}
export function reviewedStep(session){
 return (session.reviewedSteps||[]).includes(session.index);
}
export function finishLearningReview(session,id,correct,phaseBefore,now=Date.now()){
 session.reviewedSteps=[...(session.reviewedSteps||[]),session.index];
 if(!correct&&phaseBefore===1){
  // Three other cards before retry, or the available remainder of a short round.
  const tail=session.ids.slice(session.index+1);
  if(!tail.includes(id)){
   const index=Math.min(session.index+4,session.ids.length);session.ids.splice(index,0,id);
   session.reviewedSteps=session.reviewedSteps.map(i=>i>=index?i+1:i);
   session.retrySteps=Object.fromEntries(Object.entries(session.retrySteps||{}).map(([i,v])=>[Number(i)>=index?Number(i)+1:i,v]));
   session.retrySteps[index]=tail.length?0:now+60000;
  }
 }
}

// Reconcile a saved or already open due round with the shared Supabase snapshot.
// Keep step indexes (including delayed phase-1 repeats) aligned with their cards.
export function refreshDueRound(round,due,restoring=false){
 if(round?.mode!=='learn'||round.category!=='Fällige Karten'||round.pending||round.correction)return round;
 const reviewed=new Set(round.reviewedSteps);
 const keep=round.ids.map((_,i)=>i).filter(i=>reviewed.has(i)?!restoring:due(round.ids[i]));
 if(!keep.some(i=>!reviewed.has(i)))return null;
 if(keep.length===round.ids.length)return round;
 const same=keep.includes(round.index);
 let index=same?keep.indexOf(round.index):keep.findIndex(i=>i>round.index&&!reviewed.has(i));
 if(index<0)index=keep.findIndex(i=>!reviewed.has(i));
 return {...round,ids:keep.map(i=>round.ids[i]),index,revealed:same&&round.revealed,
  reviewedSteps:keep.flatMap((i,n)=>reviewed.has(i)?[n]:[]),
  retrySteps:Object.fromEntries(keep.flatMap((i,n)=>round.retrySteps?.[i]===undefined?[]:[[n,round.retrySteps[i]]]))};
}
