const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hints={falar:'ich sprach · du sprachst · wir sprachen',comer:'ich aß · du aßest · wir aßen',dormir:'ich schlief · du schliefst · wir schliefen',ir:'ich ging · du gingst · wir gingen',ser:'ich war · du warst · wir waren',ter:'ich hatte · du hattest · wir hatten',estar:'ich war · du warst · wir waren',fazer:'ich machte · du machtest · wir machten',dizer:'ich sagte · du sagtest · wir sagten',querer:'ich wollte · du wolltest · wir wollten',poder:'ich konnte · du konntest · wir konnten',ver:'ich sah · du sahst · wir sahen',dar:'ich gab · du gabst · wir gaben',sair:'ich ging aus · du gingst aus · wir gingen aus',chegar:'ich kam an · du kamst an · wir kamen an'};
const plurals={falar:'falaram',comer:'comeram',dormir:'dormiram',ir:'foram',ser:'foram',ter:'tiveram',estar:'estiveram',fazer:'fizeram',dizer:'disseram',querer:'quiseram',poder:'puderam',ver:'viram',dar:'deram',sair:'saíram',chegar:'chegaram'};
export function pastCardHtml(card,revealed,test=false){
 const c=card.learning_content;
 const table=(rows,caption)=>'<table class="past-table"><caption>'+esc(caption)+'</caption><tbody>'+rows.map(([p,f])=>'<tr class="'+(p==='a gente'?'past-extra':'')+'"><th scope="row">'+esc(p)+'</th><td lang="pt-BR">'+esc(f)+'</td></tr>').join('')+'</tbody></table>';
 const [eu,voce,nos]=c.past,plural=c.past.find(([p])=>p==='eles')?.[1]||plurals[c.infinitive];
 const tense=c.tense==='imperfeito'?'Pretérito Imperfeito':'Pretérito Perfeito';
 const full=[eu,voce,['ele / ela',voce[1]],nos,['vocês',plural],['eles / elas',plural],['a gente',voce[1]]];
 const answer=c.past.map(([p,f])=>p+' '+f).join(' · ');
 return '<button class="flashcard past-card '+(revealed?'revealed':'')+'" data-action="flip" aria-pressed="'+revealed+'" aria-label="'+(revealed?'Frage ansehen':'Antwort aufdecken')+'" '+(test&&revealed?'disabled':'')+'><span class="past-label">'+(revealed?tense:'VERGANGENHEIT · '+tense.replace('Pretérito ',''))+'</span>'+
 (revealed?'<span class="past-answer" lang="pt-BR">'+esc(answer)+'</span>':'<span class="past-verb" lang="pt-BR">'+esc(c.infinitive)+'</span><span class="past-meaning">'+esc(card.german.replace(' (Ort/Zustand)',' – Ort/Zustand').replace(' (Identität)',' – Identität'))+'</span>')+
 '<span class="past-example">'+esc(revealed?card.example_pt:card.example_de)+'</span>'+
 (revealed?'<span class="past-translation">'+esc(card.example_de)+'</span>':'<span class="past-hint">'+esc(c.past.length===4?'ich · du · wir · sie':hints[c.infinitive])+'</span>')+
 '<span class="past-tap">'+(revealed?'↻ Frage ansehen':'↻ Antwort aufdecken')+'</span></button>'+
 (revealed?'<div class="audio-controls"><button class="direction" data-action="speak-answer">🔊 Lösung</button><button class="direction" data-action="speak-example">🔊 Beispiel</button></div><p class="past-root">Verb: '+esc(c.infinitive)+'</p><section class="conjugation past-primary">'+table(full,tense+' · '+c.infinitive)+'</section><details class="grammar-explanation past-present"><summary>Präsens zum Vergleich</summary>'+table(c.present_full||c.present,'Presente · '+c.infinitive)+'</details>'+(card.note?'<p class="learning-note">'+esc(card.note)+'</p>':''):'');
}
