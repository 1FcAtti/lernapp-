import {cardProgress,isDue} from './learning.js';

// Read-only projection of the same cloud/IndexedDB snapshot used for learning.
// Never writes progress or substitutes a new date for a saved review date.
export function phaseGroups(cards,rows,now=Date.now()){
 const groups=Array.from({length:6},(_,i)=>({phase:i+1,entries:[],dueCount:0,nextReviewAt:null}));
 for(const card of cards){
  const progress=cardProgress(card.id,rows),group=groups[progress.phase-1];
  if(!group)continue;
  const parsed=Date.parse(progress.next_review_at);
  const reviewAt=!progress.mastered_at&&Number.isFinite(parsed)?parsed:null,due=isDue(progress,now);
  group.entries.push({card,progress,reviewAt,due});
  if(due)group.dueCount++;
  if(reviewAt!==null&&(group.nextReviewAt===null||reviewAt<group.nextReviewAt))group.nextReviewAt=reviewAt;
 }
 for(const group of groups)group.entries.sort((a,b)=>{
  if(a.due!==b.due)return a.due?-1:1;
  // Unlearned cards have no timestamp and are already available.
  const at=a.reviewAt??(a.due?-Infinity:Infinity),bt=b.reviewAt??(b.due?-Infinity:Infinity);
  if(at!==bt)return at<bt?-1:1;
  return a.card.german.localeCompare(b.card.german,'de')||a.card.id-b.card.id;
 });
 return groups;
}
const sameDay=(a,b)=>a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()&&a.getDate()===b.getDate();
export function reviewTime(value,now=Date.now(),absolute=false){
 if(value===null||value===undefined||value==='')return 'sofort verfügbar';
 const date=new Date(value),today=new Date(now);
 if(Number.isNaN(date.getTime()))return 'Termin unbekannt';
 const clock=date.toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'});
 if(!absolute){
  if(sameDay(date,today))return `heute, ${clock}`;
  const tomorrow=new Date(today);tomorrow.setDate(tomorrow.getDate()+1);
  if(sameDay(date,tomorrow))return `morgen, ${clock}`;
 }
 return `${date.toLocaleDateString('de-DE',{day:'numeric',month:'short',...(date.getFullYear()!==today.getFullYear()?{year:'numeric'}:{})})}, ${clock}`;
}
export function nextReviewLabel(group,now=Date.now()){
 if(!group.entries.length)return 'keine geplant';
 if(group.dueCount)return 'jetzt fällig';
 return group.nextReviewAt===null?'keine geplant':reviewTime(group.nextReviewAt,now);
}

// The completed view is a projection, not an SRS group. Keep even a past-tense card
// with the same spelling: the overview lists every completed card by its original ID.
export function finishedCategory(name){
 if(name==='Unregelmäßige Verben')return 'Verben';
 if(name==='Adjektive & Beschreibungen')return 'Adjektive';
 return name;
}
const searchKey=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/ß/g,'ss').trim();
export function completedCards(cards,rows,category='',query=''){
 const q=searchKey(query);
 return cards.filter(c=>rows.get(c.id)?.mastered_at&&(!category||finishedCategory(c.category)===category)
   &&(!q||searchKey([c.portuguese,c.german,c.learning_content?.infinitive].join(' ')).includes(q)))
  .sort((a,b)=>a.portuguese.localeCompare(b.portuguese,'pt-BR')||a.id-b.id);
}
