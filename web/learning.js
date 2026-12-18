export function cardProgress(cardId, rows) {
  return rows.get(cardId) || {flashcard_id:cardId,phase:1,phase1_correct_streak:0,next_review_at:null,last_reviewed_at:null,first_seen_at:null,correct_count:0,incorrect_count:0};
}
export function isDue(progress, now=Date.now()) { return !progress.mastered_at && (!progress.next_review_at || Date.parse(progress.next_review_at)<=now); }
export function phaseCounts(cards, rows) {
  const counts=[0,0,0,0,0,0];for(const card of cards)counts[cardProgress(card.id,rows).phase-1]++;return counts;
}
export function completedTests(events, imports=[]) {
  const groups=new Map();
  for(const e of events){if(!e.test_id)continue;if(!groups.has(e.test_id))groups.set(e.test_id,[]);groups.get(e.test_id).push(e);}
  const list=[];
  for(const [id,group] of groups){if(group.length!==20)continue;const right=group.filter(e=>e.correct).length;list.push({id,right,wrong:20-right,percent:right*5,date:group.map(e=>e.reviewed_at).sort().at(-1)});}
  for(const item of imports){if(Array.isArray(item.legacy_history))list.push(...item.legacy_history.filter(h=>h&&Number.isFinite(h.percent)&&typeof h.date==='string'&&!Number.isNaN(Date.parse(h.date))));}
  return [...new Map(list.map(h=>[h.id||`${h.date}:${h.right}:${h.wrong}`,h])).values()].sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)).slice(0,20);
}
