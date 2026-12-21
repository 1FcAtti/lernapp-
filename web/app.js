import {createStories} from './stories.js';
import {pastCardHtml} from './past-card.js';
import { selectTest, score, escapeHtml as esc, validCards } from './core.js';
import { openTrainer, markSeen, reviewCard, importLegacy, synchronize, getSyncStatus, saveUI } from './offline.js';
import {installPWA} from './pwa.js';
import {cardProgress,isDue,completedTests} from './learning.js';
import {phaseGroups,reviewTime,nextReviewLabel,completedCards,finishedCategory} from './phase-view.js';
import {practiceAnswers,matchesAnswer,reviewedStep,finishLearningReview,refreshDueRound} from './practice.js';
import {speakPortuguese,stopSpeech} from './speech.js';

const app = document.querySelector('#app');
const status = document.querySelector('#data-status');
const LEGACY_KEY = 'portugues-trainer-v1';
let storageAvailable = true;
function read(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { storageAvailable = false; } }
let user=null, direction='de-pt', seen=new Set(), history=[], previous=[], session=null;
let cards=[], byId=new Map(), progressRows=new Map(), cloudImports=[], sourceStatus='';
let busy=false, syncing=false, refreshRequested=false, epoch=0, legacySource='';
let selectedPhase=null,finished=null;
const stories=createStories({app, snapshot:()=>({cards,progressRows}),home:goHome, refresh:async()=>{const snapshot=await synchronize(true);if(snapshot)await useSnapshot(snapshot);},notify:inform});
const notice=document.querySelector('#notice');
function inform(message,error=false){notice.textContent=message;notice.hidden=!message;notice.classList.toggle('error',error);}
function uiKey(){return 'portugues-ui-v2:'+user.id;}
function progressFor(id){return cardProgress(id,progressRows);}
function dueCards(){return cards.filter(c=>isDue(progressFor(c.id)));}
function acceptProgress(row){if(!row||row.user_id!==user.id||!Number.isInteger(row.flashcard_id))throw Error('Der Lernstand konnte nicht bestätigt werden.');progressRows.set(row.flashcard_id,row);if(row.first_seen_at)seen.add(row.flashcard_id);}
const meta = {
  'Verben': ['01','Handeln, sprechen, loslegen.','coral'],
  'Unregelmäßige Verben': ['02','Mit allen Präsensformen.','gold'],
  'Nomen': ['03','Dinge, Menschen & Alltag.','blue'],
  'Zeit & Häufigkeit': ['04','Heute, morgen, manchmal.','purple'],
  'Satzbausteine': ['05','Wörter zu Sätzen verbinden.','green'],
  'Pronomen & kleine Wörter': ['06','Kleine Wörter, große Hilfe.','blue'],
  'Adjektive & Beschreibungen': ['07','So sieht die Welt aus.','coral'],
  'Präpositionen & Orte': ['08','Hier, dort & unterwegs.','gold'],
  'Alltagssätze': ['09','So klingt der Alltag in Brasilien.','coral'],
  'Grammatik-Anwendung': ['10','Kurze Sätze. Kleine Aha-Momente.','blue'],
  'Grammatik-Übersicht': ['11','Die Regeln kompakt im Blick.','purple']
};
function persist() { if(user){const ui={direction,previous,session};write(uiKey(),ui);saveUI(structuredClone(ui)).catch(()=>inform('Die laufende Runde konnte nicht lokal gespeichert werden. Bitte Gerätespeicher prüfen.',true));} updateStatus(); }
function updateStatus() { const s=getSyncStatus();status.textContent=[s.connection,s.pending?`${s.pending} Änderungen noch zu synchronisieren`:s.lastSync&&!s.error&&s.connection==='Online'?'Fortschritt synchronisiert':'',s.error].filter(Boolean).join(' · '); }
function categories() { return [...new Set(cards.map(c=>c.category))].sort((a,b)=>(meta[a]?.[0]||a).localeCompare(meta[b]?.[0]||b)); }
function directionLabel() { return direction === 'de-pt' ? 'Deutsch → Português' : 'Português → Deutsch'; }
function categoryCards(category) { return cards.filter(c=>c.category===category); }
function progress(value,max) { return `<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${value}" aria-label="Fortschritt"><span style="width:${max?value/max*100:0}%"></span></div>`; }
function goHome() { stories.close(); if(session?.pending||session?.correction){inform('Bitte schließe zuerst die offene Lernübung ab.',true);return;} stopSpeech();selectedPhase=null;finished=null;session=null; persist(); render(); window.scrollTo(0,0);sync(true); }
function home() {
  const totalSeen = cards.filter(c=>seen.has(c.id)).length;
  app.innerHTML = `${legacyBanner()}<section class="hero"><div><div class="eyebrow"><span></span> DEIN PORTUGIESISCH. DEIN TEMPO.</div><h1>Ein bisschen.<br><em>Jeden Tag.</em></h1><p>Vom ersten Wort zum nächsten Gespräch.<br>Deine Karteikarten für den Alltag in Brasilien.</p></div><div class="overview"><span class="tiny">DEIN FORTSCHRITT</span><div class="big-number">${totalSeen}<span> / ${cards.length}</span></div><p>Karten aufgedeckt</p>${progress(totalSeen,cards.length)}<span class="footnote">Alles zählt. Auch fünf Minuten.</span></div></section>
  ${phasePanel()}<button class="story-entry" data-action="stories"><span class="book-icon" aria-hidden="true">Aa</span><span><strong>Geschichten</strong><small>Lesen und neue Wörter merken</small></span></button><button class="test-banner" data-action="test"><span class="test-symbol" aria-hidden="true">✦</span><span class="test-copy"><span class="tiny">BEREIT FÜR EINE KLEINE RUNDE?</span><strong>Test – 20 Fragen</strong><span>Alle Kategorien. Jedes Mal neu gemischt.</span></span><span class="test-arrow" aria-hidden="true">↗</span></button>
  <section class="categories"><div class="section-title"><div><span class="eyebrow">KARTE FÜR KARTE</span><h2>Was möchtest du lernen?</h2></div><span class="pill">${categories().length} Kategorien</span></div><div class="category-grid">${categories().map(cat=>{
    const group=categoryCards(cat), count=group.filter(c=>seen.has(c.id)).length, info=meta[cat]||['+','Weiterlernen.','green'];
    return `<button class="category" data-action="category" data-category="${esc(cat)}"><div class="category-top"><span class="cat-icon ${info[2]}">${info[0]}</span><span class="card-count">${group.length} Karten <span aria-hidden="true">↗</span></span></div><h3>${esc(cat)}</h3><p>${info[1]}</p><div class="category-bottom"><span>${count} von ${group.length} angesehen</span>${count===group.length?'<span>✓</span>':''}</div>${progress(count,group.length)}</button>`;
  }).join('')}</div></section>
  <section class="bottom-note"><div><strong>So lernst du</strong><p>Kategorie wählen, übersetzen, Karte antippen.<br>Beispiele helfen dir, die Wörter im Alltag zu benutzen.</p></div><div><strong>${history.length?'Dein letzter Test':'Auf allen Geräten weiterlernen'}</strong><p>${history.length?`${history[0].right} richtig · ${history[0].wrong} falsch · ${history[0].percent} %<br>${new Date(history[0].date).toLocaleDateString('de-DE')}`:'Ein fester Lernstand für Adrian.<br>Auf jedem Gerät direkt weiterlernen.'}</p></div></section><button class="legacy-reopen" data-action="legacy-show">Lokale Daten zur Übernahme prüfen</button>`;
}
function currentCard() { return byId.get(session.ids[session.index]); }
function cardHtml(card, revealed, test) {
  if(card.learning_content?.kind==='past-verb')return pastCardHtml(card,revealed,test);
  const content=card.learning_content||{},overview=content.kind==='overview';
  const activeDirection = overview?'de-pt':test ? session.direction : direction;
  const frontIsDe = activeDirection==='de-pt';
  const question = frontIsDe?card.german:card.portuguese;
  const answer = frontIsDe?card.portuguese:card.german;
  const questionExample=frontIsDe?card.example_de:card.example_pt;
  const answerExample=frontIsDe?card.example_pt:card.example_de;
  const lang = revealed?(frontIsDe?'pt-BR':'de'):(frontIsDe?'de':'pt-BR');
  const portugueseVisible=frontIsDe?revealed:!revealed;
  return `<button class="flashcard ${overview?'overview-card':''} ${revealed?'revealed':''}" data-action="flip" aria-label="${revealed?'Frage erneut anzeigen':'Antwort aufdecken'}" aria-pressed="${revealed}" ${test&&revealed?'disabled':''}><span class="card-label">${overview?'GRAMMATIK-ÜBERSICHT':revealed?'DIE ANTWORT':frontIsDe?'AUF DEUTSCH':'EM PORTUGUÊS'}<span>${revealed?(frontIsDe?'PT':'DE'):(frontIsDe?'DE':'PT')}</span></span>${revealed?`<span class="question-reminder">${esc(question)}</span>`:''}<span class="card-word" lang="${lang}">${esc(revealed?answer:question)}</span><span class="example" lang="${lang}">${esc(revealed?answerExample:questionExample)}</span>${revealed?`<span class="example-translation">${esc(questionExample)}</span>`:''}<span class="tap-hint">${revealed?(test?'Vergleiche deine Antwort und bewerte dich.':'↻ Noch einmal die Frage ansehen'):'↻ Antippen zum Aufdecken'}</span></button>
  ${overview&&revealed&&content.table?`<div class="grammar-table-wrap"><table class="grammar-table"><caption>Die Regel im Überblick</caption><thead><tr>${content.table.headers.map(h=>`<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${content.table.rows.map(row=>`<tr>${row.map(cell=>`<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:''}
  ${portugueseVisible?`<div class="audio-controls"><button class="direction" data-action="speak-answer" aria-label="Portugiesische Lösung vorlesen">🔊 Lösung</button>${card.example_pt?'<button class="direction" data-action="speak-example" aria-label="Portugiesischen Beispielsatz vorlesen">🔊 Beispiel</button>':''}<span>Português · Brasil</span></div>${card.verb_infinitives?.length?`<p class="verb-roots">Verben: <span lang="pt-BR">${card.verb_infinitives.map(esc).join(' · ')}</span></p>`:''}`:''}
  ${revealed&&content.source==='story'&&Array.isArray(content.examples)?content.examples.slice(1).map(p=>`<div class="extra-example"><span lang="pt-BR">${esc(p.pt)}</span><small>${esc(p.de)}</small></div>`).join(''):''}
  ${revealed&&content.rule?`<p class="grammar-rule">Warum? ${esc(content.rule)}</p>`:''}
  ${revealed&&content.explanation?`<details class="grammar-explanation"><summary>Einfach erklärt</summary><p>${esc(content.explanation)}</p></details>`:''}
  ${revealed&&card.conjugation?.length?`<section class="conjugation"><div class="section-title"><h3>Präsens · ${esc(card.portuguese)}</h3><span class="pill">Konjugation</span></div><dl>${card.conjugation.map(row=>`<div><dt>${esc(row.pronoun)} <span>${esc(row.german)}</span></dt><dd lang="pt-BR">${esc(row.form)}</dd></div>`).join('')}</dl></section>`:''}
  ${revealed&&card.note?`<p class="learning-note">${esc(card.note)}</p>`:''}
  ${revealed&&card.source_note&&!card.conjugation?.length?`<p class="learning-note">${esc(card.source_note)}</p>`:''}`;
}
function learning() {
  const card=currentCard();
  const retryAt=session.retrySteps?.[session.index]||0,waiting=retryAt>Date.now();
  app.innerHTML=`<div class="study-shell"><div class="study-toolbar"><button class="text-button" data-action="home">← Kategorien</button><button class="direction" data-action="direction" aria-label="Sprachrichtung wechseln">⇄ ${directionLabel()}</button></div><div class="study-title"><span class="eyebrow">DEINE LERNRUNDE</span><h1>${esc(session.category)}</h1><div class="study-counter"><span>Karte ${session.index+1} von ${session.ids.length}</span><span>${new Set(session.ids.filter(id=>seen.has(id))).size} aufgedeckt</span></div>${progress(session.index+1,session.ids.length)}</div>${phaseInfo(card.id)}${waiting?`<section class="retry-pause"><h2>Kurz sacken lassen.</h2><p>In dieser Runde ist keine andere Karte mehr übrig. Dieser Versuch ist ab ${new Date(retryAt).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})} bereit.</p><button class="primary" data-action="resume-retry">Noch einmal prüfen</button></section>`:`${cardHtml(card,session.revealed,false)}${session.revealed&&!reviewedStep(session)?gradingButtons():reviewedStep(session)?'<p class="study-tip">✓ Bewertung gespeichert</p>':''}`}<nav class="navigation" aria-label="Kartennavigation"><button class="secondary" data-action="prev" ${session.index===0||session.correction?'disabled':''}>← Zurück</button><button class="primary" data-action="${session.index===session.ids.length-1?'home':'next'}" ${session.correction?'disabled':''}>${session.index===session.ids.length-1?'Zur Übersicht ✓':'Nächste Karte →'}</button></nav><p class="study-tip">Erst selbst übersetzen. Dann aufdecken.</p></div>`;
}
function testView() {
  const card=currentCard();
  app.innerHTML=`<div class="study-shell"><div class="study-toolbar"><button class="text-button" data-action="home">← Zur Übersicht</button><span class="pill">${session.direction==='de-pt'?'DE → PT':'PT → DE'}</span></div><div class="study-title"><span class="eyebrow">DEIN ZUFALLSTEST</span><h1>20 kleine Schritte.</h1><div class="study-counter"><span>Frage ${session.index+1} von 20</span><span>${esc(card.category)}</span></div>${progress(session.index,20)}</div>${phaseInfo(card.id)}${cardHtml(card,session.revealed,true)}${!session.revealed?`<label class="answer-label" for="answer">Deine Antwort <span>(freiwillig)</span></label><textarea id="answer" rows="2" placeholder="Übersetzung eintippen oder im Kopf beantworten …" autocomplete="off" autocapitalize="sentences" spellcheck="false">${esc(session.draft||'')}</textarea><button class="primary full" data-action="flip">Antwort aufdecken</button>`:`${session.draft?`<p class="your-answer"><strong>Deine Antwort:</strong> ${esc(session.draft)}</p>`:''}${gradingButtons()}<p class="study-tip">Sinngleiche Antworten zählen auch. Eine richtige Antwort vor dem Wiederholungstermin erhöht die Phase nicht.</p>`}</div>`;
}
function resultView() {
  const result=score(session.answers);
  app.innerHTML=`<div class="result"><span class="eyebrow">RUNDE GESCHAFFT</span><div class="result-mark" aria-hidden="true">✦</div><h1>${result.percent>=80?'Muito bem!':'Weiter so!'}</h1><p>Jede Runde bringt dich ein Stück weiter.</p><div class="result-percent">${result.percent}<span>%</span></div><div class="score-grid"><div><strong>${result.right}</strong><span>Richtig</span></div><div><strong>${result.wrong}</strong><span>Falsch</span></div></div><button class="primary full" data-action="test">Neuen Test starten ↗</button><button class="secondary full" data-action="home">Zurück zu den Kategorien</button><p class="study-tip">Die nächste Runde bringt dir 20 neue Karten.</p></div>`;
}
function gradingButtons(){
  if(session?.correction&&!session.correction.passed)return correctionHtml();
  if(session?.pending)return `<p class="learning-note">Die Bewertung ist noch nicht bestätigt. Erneutes Speichern zählt sie nicht doppelt.</p><button class="primary full" data-action="retry-grade" ${busy?'disabled':''}>${busy?'Wird gespeichert …':'Bewertung erneut speichern'}</button>`;
  return `<div class="grading"><button class="incorrect" data-action="wrong" ${busy?'disabled':''}>✕ Kann ich nicht</button><button class="correct" data-action="right" ${busy?'disabled':''}>✓ Kann ich</button></div>`;
}
function correctionHtml(){const card=currentCard(),c=session.correction;return `<section class="correction"><h2>Einmal selbst schreiben</h2><p>Tippe die portugiesische Lösung ab. ${card.learning_content?.kind==='overview'?'Hier reicht dieser kurze Merksatz.':(card.learning_content?.kind==='past-verb'?'Bei Verbkarten: '+card.learning_content.past.map(([p])=>p).join(' · ')+'.':'Bei einem Lernwort reicht das Wort.')}</p><p class="copy-solution" lang="pt-BR">${esc(practiceAnswers(card)[0])}</p><label for="correction-answer">Portugiesische Lösung</label><textarea id="correction-answer" rows="2" autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="correction-feedback">${esc(c.draft||'')}</textarea><p id="correction-feedback" role="status">${c.error?'Noch nicht ganz. Vergleiche die Wörter mit der Lösung oben.':'Akzente, Großschreibung und Satzzeichen müssen nicht exakt übereinstimmen.'}</p><button class="primary full" data-action="check-correction">Prüfen und weiter</button></section>`;}
function phaseInfo(id){const p=progressFor(id);return `<div class="phase-info"><span class="pill">Phase ${p.phase} / 6${p.phase===1&&p.phase1_correct_streak===1?' · 1 von 2 richtig':''}</span><span>${p.mastered_at?'Abgeschlossen':isDue(p)?'Jetzt fällig':`Wiederholen: ${esc(reviewTime(p.next_review_at,Date.now(),true))}`} · ${p.correct_count} ✓ / ${p.incorrect_count} ✕</span></div>`;}
const wordCount=n=>n+(n===1?' Wort':' Wörter');
function masteredTile(){
 const n=cards.filter(c=>progressRows.get(c.id)?.mastered_at).length;
 return `<button type="button" class="finished-tile" data-action="finished"><span aria-hidden="true">✓</span><strong>Fertig gelernt · ${wordCount(n)}</strong><span>Ansehen</span></button>`;
}
function finishedList(){
 const list=completedCards(cards,progressRows,finished.category,finished.query);
 const count=`<p class="finished-total" role="status">${wordCount(list.length)}</p>`;
 if(!list.length)return count+`<p class="phase-empty">${finished.category||finished.query?'Keine passenden Wörter.':'Hier erscheint eine Karte, sobald du sie nach der Wartezeit in Phase 6 richtig beantwortet hast.'}</p>`;
 return count+`<ul class="phase-card-list">${list.map(c=>`<li class="finished-word" data-card-id="${c.id}"><div><strong lang="pt-BR">${esc(c.learning_content?.kind==='past-verb'?c.learning_content.infinitive:c.portuguese)}</strong><span lang="de">${esc(c.german)}</span></div><small>${esc(c.category)}</small></li>`).join('')}</ul>`;
}
function showFinished(){
 const existing=app.querySelector?.('#finished-list');
 if(existing){existing.innerHTML=finishedList();return;}
 const groups=[...new Set(categories().map(finishedCategory))];
 app.innerHTML=`<section class="study-shell phase-detail">
 <div class="study-toolbar"><button class="text-button" data-action="finished-close">Zurück zur Übersicht</button><button class="direction" data-action="sync">Abgleichen</button></div>
 <div class="study-title"><h1>Fertig gelernt</h1></div>
 <div class="finished-filters">
 <input type="search" id="finished-query" placeholder="Portugiesisch oder Deutsch" aria-label="Wörter suchen" autocomplete="off" autocapitalize="none" value="${esc(finished.query)}">
 <select id="finished-category" aria-label="Kategorie"><option value="">Alle Kategorien</option>${groups.map(g=>`<option value="${esc(g)}" ${finished.category===g?'selected':''}>${esc(g)}</option>`).join('')}</select>
 </div><div id="finished-list">${finishedList()}</div></section>`;
}
function phasePanel(){const now=Date.now(),groups=phaseGroups(cards,progressRows,now),due=dueCards().length;return `<section class="phases"><div class="section-title"><div><span class="eyebrow">MIT ABSTAND BESSER LERNEN</span><h2>Deine sechs Lernphasen</h2></div><button class="direction" data-action="sync">↻ Abgleichen</button></div><div class="phase-grid">${groups.map(group=>`<button class="phase-tile" data-action="phase" data-phase="${group.phase}" aria-label="Phase ${group.phase}: ${group.entries.length} Karten. Nächste Karte: ${esc(nextReviewLabel(group,now))}. Liste öffnen"><span>Phase ${group.phase}</span><strong>${group.entries.length}</strong><small>Nächste Karte:<br>${esc(nextReviewLabel(group,now))}</small><span class="phase-open-hint">${group.phase===6&&group.entries.some(e=>e.progress.mastered_at)?group.entries.filter(e=>e.progress.mastered_at).length+' abgeschlossen':'Karten ansehen ↗'}</span></button>`).join('')}</div>${masteredTile()}<button class="primary full" data-action="due" ${due?'':'disabled'}>${due?`${due} fällige Karten lernen →`:'Alles wiederholt – bis zur nächsten Runde!'}</button><details><summary>Wie funktionieren die Phasen?</summary><p>Phase 1 ist dein Einlernmodus: falsch → abtippen und später in derselben Lernrunde erneut; einmal richtig → 30 Minuten Pause; danach erneut richtig → Phase 2, morgen wiederholen. Ein Fehler in Phase 1 setzt den ersten Erfolg zurück. Bei nur einer verbleibenden Karte gibt es eine kurze Minute Pause. Nach 30 Tagen in Phase 6 schließt du eine fällige Karte mit der nächsten richtigen Antwort dauerhaft ab. Du kannst sie freiwillig weiter üben. Bis dahin gilt: bei Fälligkeit richtig → nächste Phase (3: 5 Tage, 4: 10 Tage, 5: 15 Tage, 6: 30 Tage); falsch → genau eine Phase zurück. Bei 2 → 1 ist die nächste Wiederholung morgen. In Phase 1 und 2 tippst du nach Fehlern die Lösung ab. Der Test behält genau 20 verschiedene Fragen; Fehler kannst du danach unter „Fällige Karten“ üben. Bestehende Termine bleiben beim App-Update erhalten. Aufdecken allein ändert keine Phase.</p></details></section>`;}
function legacyData(){const old=read(LEGACY_KEY,{});return old&&typeof old==='object'?old:{};}
function legacyBanner(){
  const old=legacyData(),ids=Array.isArray(old.seen)?old.seen.filter(id=>byId.has(id)):[],h=Array.isArray(old.history)?old.history:[];
  if((!ids.length&&!h.length)||cloudImports.some(x=>x.source_key===legacySource)||read(uiKey()+':legacy-decision',false))return '';
  return `<section class="legacy-banner"><strong>Dein bisheriger Stand auf diesem Gerät</strong><p>${ids.length} angesehene Karten und ${h.length} lokale Testergebnisse gefunden. Für <b>${esc(user.username)}</b> übernehmen? Vorhandener Cloud-Fortschritt bleibt unverändert. Angesehene Karten starten in Phase 1; aus alten Gesamtergebnissen werden keine Einzelkarten-Zähler errechnet.</p><div class="grading"><button class="primary" data-action="legacy-import">Diesen Stand übernehmen</button><button class="secondary" data-action="legacy-dismiss">Später</button></div></section>`;
}
function accountView(){document.querySelector('#account').innerHTML=user?`<span>☁ ${esc(user.username)} · Offline lernen · Online abgleichen</span>`:'';}
function phaseDetail(){
 const now=Date.now(),group=phaseGroups(cards,progressRows,now)[selectedPhase-1];
 const local=getSyncStatus();
 app.innerHTML=`<section class="study-shell phase-detail"><div class="study-toolbar"><button class="text-button" data-action="phase-close">← Zurück zur Übersicht</button><button class="direction" data-action="sync">↻ Abgleichen</button></div><div class="study-title"><span class="eyebrow">DEINE WIEDERHOLUNGSTERMINE</span><h1>Phase ${group.phase}</h1><div class="study-counter"><span>${group.entries.length} ${group.entries.length===1?'Karte':'Karten'}</span><span>${group.dueCount} jetzt fällig</span></div><p class="phase-list-note">Früheste Termine zuerst · Uhrzeiten auf deinem Gerät${local.connection==='Offline'?'<br>Offline · Lokal gespeicherte Termine inklusive deiner Offline-Bewertungen.':''}</p></div>${group.entries.length?`<ol class="phase-card-list">${group.entries.map(({card,progress:p,reviewAt,due},i)=>`<li class="phase-card-row ${due?'is-due':''}" data-card-id="${card.id}"><span class="phase-card-number" aria-hidden="true">${i+1}.</span><div class="phase-card-content"><p class="phase-card-words"><strong lang="de">${esc(card.german)}</strong><span aria-hidden="true"> — </span><span lang="pt-BR">${esc(card.portuguese)}</span></p><div class="phase-card-tags"><span class="pill">Phase ${p.phase}</span>${p.mastered_at?'<strong class="due-badge">Gelernt ✓</strong>':due?'<strong class="due-badge">Jetzt fällig</strong>':''}</div><p class="phase-card-date">${p.mastered_at?'Abgeschlossen am '+esc(reviewTime(p.mastered_at,now,true)):(due?'Termin':'Wieder fällig')+': '}${p.mastered_at?'':reviewAt!==null?`<time datetime="${esc(p.next_review_at)}">${esc(reviewTime(reviewAt,now,due))}</time>`:esc(p.next_review_at?'Termin unbekannt':'Neu · sofort verfügbar')}</p>${p.last_reviewed_at?`<p class="phase-card-last">Zuletzt gelernt: <time datetime="${esc(p.last_reviewed_at)}">${esc(reviewTime(p.last_reviewed_at,now,true))}</time></p>`:''}</div></li>`).join('')}</ol>`:'<div class="phase-empty"><p>In dieser Phase liegen noch keine Karten.</p><p>Nächste Karte: keine geplant</p></div>'}</section>`;
}
function render(){accountView();if(!user)return;if(stories.active){stories.refreshView();return;}if(finished)showFinished();else if(selectedPhase!==null)phaseDetail();else if(!session)home();else if(session.mode==='learn')learning();else if(session.mode==='result')resultView();else testView();}
function startTest(){const ids=selectTest(cards,previous);previous=ids;session={mode:'test',ids,index:0,answers:[],revealed:false,direction,draft:'',testId:crypto.randomUUID()};persist();render();window.scrollTo(0,0);}
async function grade(correct){
  if(busy||!user||!session||!['test','learn'].includes(session.mode)||!session.revealed)return;
  if(session.mode==='test'&&session.answers.length!==session.index)return;
  if(session.mode==='learn'&&reviewedStep(session))return;
  if((session.retrySteps?.[session.index]||0)>Date.now())return;
  if(session.correction&&!session.correction.passed)return;
  const phaseBefore=session.pending?.phaseBefore||session.correction?.phaseBefore||progressFor(currentCard().id).phase;
  const actor=user.id,active=session,afterTyping=!!session.correction;
  if(!session.pending)session.pending={id:currentCard().id,correct,phaseBefore,expected:progressFor(currentCard().id).last_reviewed_at??null,eventId:crypto.randomUUID(),testId:session.testId||null};
  const pending=session.pending;busy=true;persist();inform('');
  try{
    const row=session.correction?.recorded?progressFor(pending.id):
      await reviewCard(pending.id,pending.correct,pending.eventId,pending.testId,pending.expected);
    if(user?.id!==actor||session!==active)return;
    acceptProgress(row);session.pending=null;
    if(!afterTyping&&row.outcome==='stale'){
      session.revealed=false;reconcile();persist();refreshRequested=true;
      inform('Diese Karte wurde bereits an anderer Stelle bewertet. Lernstand aktualisiert.');return;
    }
    pending.phaseBefore=row.before??pending.phaseBefore;
    if(!pending.correct&&pending.phaseBefore<=2&&!afterTyping){
      // Typing gates navigation, not the database write. Never grade the correction twice.
      session.correction={id:pending.id,phaseBefore:pending.phaseBefore,draft:'',passed:false,recorded:true};
      persist();inform('');return;
    }
    session.correction=null;
    if(session.mode==='test'){
      session.answers.push(pending.correct);
      if(session.answers.length===20){session.mode='result';history.unshift({...score(session.answers),date:new Date().toISOString()});}
      else{session.index++;session.revealed=false;session.draft='';}
    }else{
      finishLearningReview(session,pending.id,pending.correct,pending.phaseBefore);
      const next=session.ids.findIndex((_,i)=>i>session.index&&!session.reviewedSteps.includes(i));
      const remaining=next<0?session.ids.findIndex((_,i)=>!session.reviewedSteps.includes(i)):next;
      if(remaining<0)session=null;
      else{session.index=remaining;session.revealed=false;}
    }
    stopSpeech();persist();window.scrollTo(0,0);
  }catch(error){inform(friendlyError(error,'Die Bewertung wurde nicht bestätigt. Bitte erneut speichern.'),true);}
  finally{busy=false;if(user?.id===actor){render();updateStatus();runDeferred();}}
}
function validSession(s){
  if(!s||!['learn','test','result'].includes(s.mode)||!Array.isArray(s.ids)||!s.ids.length||!s.ids.every(id=>byId.has(id))||!Number.isInteger(s.index)||s.index<0||s.index>=s.ids.length)return false;
  if(s.pending&&(!s.ids.includes(s.pending.id)||typeof s.pending.correct!=='boolean'||typeof s.pending.eventId!=='string'))return false;
  if(s.correction&&(s.correction.id!==s.ids[s.index]||![1,2].includes(s.correction.phaseBefore)))return false;
  if(s.mode==='learn'){if(!s.reviewedSteps)s.reviewedSteps=s.ids.flatMap((id,i)=>s.reviewedIds?.includes(id)?[i]:[]);return typeof s.category==='string';}
  if(new Set(s.ids).size!==s.ids.length)return false;
  return s.ids.length===20&&typeof s.testId==='string'&&['de-pt','pt-de'].includes(s.direction)&&Array.isArray(s.answers)&&s.answers.every(a=>typeof a==='boolean')&&(s.mode==='result'?s.answers.length===20:s.answers.length===s.index);
}
function friendlyError(error,fallback){if(error?.name==='AbortError'||error instanceof TypeError)return 'Keine Verbindung zu Supabase. Bitte prüfe dein Internet und versuche es erneut.';if(error?.status===429)return 'Zu viele Anfragen. Bitte warte etwas und versuche es erneut.';return fallback;}
async function useSnapshot(snapshot){
  if(!validCards(snapshot.cards))throw Error('Ungültige Kartendaten');
  cards=snapshot.cards;byId=new Map(cards.map(c=>[c.id,c]));
  if(session&&!session.ids.every(id=>byId.has(id)))session=null;
  progressRows=new Map(snapshot.progress.map(p=>[p.flashcard_id,p]));
  reconcile();
  seen=new Set(snapshot.progress.filter(p=>p.first_seen_at).map(p=>p.flashcard_id));
  cloudImports=snapshot.imports;history=completedTests(snapshot.events,cloudImports);
  sourceStatus=`☁ Synchronisiert · ${new Date().toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})}`;
}
async function boot(){
  const run=++epoch;app.innerHTML='<div class="loading" role="status">Dein Lernstand wird geladen …</div>';
  try{
    const {profile,snapshot,saved:round,refresh}=await openTrainer();if(run!==epoch)return;
    user=profile;session=null;cards=[];seen=new Set();progressRows=new Map();accountView();
    await useSnapshot(snapshot);
    const saved=round||read(uiKey(),{});direction=saved?.direction==='pt-de'?'pt-de':'de-pt';previous=Array.isArray(saved?.previous)?saved.previous:[];session=validSession(saved?.session)?saved.session:null;
    legacySource=read(LEGACY_KEY+':source',null)||crypto.randomUUID();write(LEGACY_KEY+':source',legacySource);
    reconcile(true);
    // If the app closed between the durable write and changing screens,
    // advance the same step without issuing a second review.
    if(session?.pending&&snapshot.events.some(e=>e.event_id===session.pending.eventId))
      await grade(session.pending.correct);
    render();updateStatus();stories.resume();
    if(refresh)void sync(true);
  }catch(error){if(run!==epoch)return;inform('Die Karten konnten nicht geladen werden. Bitte prüfe die Verbindung und versuche es erneut. Dein gespeicherter Lernstand wird nicht gelöscht.',true);app.innerHTML='<div class="loading"><h1>Karten gerade nicht verfügbar.</h1><p>Der Online-Abgleich ist fehlgeschlagen. Ein fehlender Offline-Cache ist nicht unbedingt die Ursache. Bestehende Lernstände bleiben gespeichert.</p><button class="primary" data-action="retry">Erneut laden</button></div>';}
}
function reconcile(restoring=false){
 const latest=refreshDueRound(session,id=>isDue(progressFor(id)),restoring);
 if(session!==latest){session=latest;persist();}
}
function runDeferred(){
 if(refreshRequested&&!busy&&!document.hidden)void sync(true);
}
function sync(force=false){
 if(!user||document.hidden)return;
 if(busy){refreshRequested=true;return;}
 if(syncing){if(force===true)refreshRequested=true;return syncing;}
 const actor=user.id,run=epoch;
 syncing=(async()=>{
  do{
   refreshRequested=false;
   const snapshot=await synchronize(force===true);
   if(!snapshot||user?.id!==actor||run!==epoch)return;
   if(busy){refreshRequested=true;return;}
   await useSnapshot(snapshot);
   if(!['answer','correction-answer'].includes(document.activeElement?.id))render();
   updateStatus();force=true;
  }while(refreshRequested&&!document.hidden&&!busy);
 })().catch(()=>inform('Abgleich gerade nicht möglich. Lokal gespeicherte Bewertungen bleiben erhalten.',true))
  .finally(()=>{syncing=false;});
 return syncing;
}
app.addEventListener('change',event=>{if(finished&&event.target.id==='finished-category'){finished.category=event.target.value;showFinished();}});
app.addEventListener('input',event=>{if(finished&&event.target.id==='finished-query'){finished.query=event.target.value;showFinished();return;}if(event.target.id==='answer'&&session?.mode==='test'){session.draft=event.target.value;persist();}if(event.target.id==='correction-answer'&&session?.correction){session.correction.draft=event.target.value;session.correction.error=false;persist();}});
async function handleAction(event){
  const button=event.target.closest('[data-action]');if(!button||button.disabled||busy)return;
  const action=button.dataset.action;
  if(action==='retry')return boot();
  if(action==='stories'&&user&&!session){stopSpeech();inform('');await stories.open();return;}
  if(!user)return;
  if(action==='speak-answer'||action==='speak-example'){
    if(session)speakPortuguese(action==='speak-example'?currentCard().example_pt:currentCard().portuguese,message=>inform(message,true));return;
  }
  if(action==='check-correction'&&session?.correction){
    if(!matchesAnswer(session.correction.draft,currentCard())){session.correction.error=true;persist();render();return;}
    session.correction.passed=true;persist();await grade(false);return;
  }
  if(session?.correction&&action!=='sync'&&action!=='retry-grade'){inform('Tippe zuerst die portugiesische Lösung ab, dann geht es weiter.',true);return;}
  if(action==='home')return goHome();
  if(action==='sync')return sync(true);
  if(action==='finished'&&!session){finished={category:'',query:''};render();window.scrollTo(0,0);return;}
  if(action==='finished-close'){finished=null;render();document.querySelector('[data-action="finished"]')?.focus?.();return;}
  if(action==='phase'&&!session){const phase=Number(button.dataset.phase);if(Number.isInteger(phase)&&phase>=1&&phase<=6){selectedPhase=phase;render();window.scrollTo(0,0);}return;}
  if(action==='phase-close'){const phase=selectedPhase;selectedPhase=null;render();document.querySelector(`[data-action="phase"][data-phase="${phase}"]`)?.focus?.();return;}
  if(action==='legacy-dismiss'){write(uiKey()+':legacy-decision',true);render();inform('Lokale Daten bleiben unverändert. Du kannst sie unten wieder zur Übernahme anbieten.');return;}
  if(action==='legacy-show'){write(uiKey()+':legacy-decision',false);render();return;}
  if(action==='legacy-import'){
    const actor=user.id;busy=true;inform('Lokaler Stand wird übernommen …');
    try{const old=legacyData(),ids=Array.isArray(old.seen)?old.seen.filter(id=>byId.has(id)):[],h=Array.isArray(old.history)?old.history.slice(0,100):[];const count=await importLegacy(legacySource,ids,h);if(user?.id===actor){write(uiKey()+':legacy-decision',true);inform(`${count} neue Fortschrittseinträge übernommen. Vorhandene Phasen und Zähler blieben unverändert.`);}}
    catch{inform('Übernahme nicht bestätigt. Die lokalen Originaldaten bleiben erhalten; du kannst es erneut versuchen.',true);}
    finally{busy=false;await sync();}return;
  }
  if(session?.pending&&action!=='retry-grade'){inform('Bitte speichere zuerst die offene Bewertung erneut.',true);return;}
  if(action==='retry-grade')return grade(session.pending.correct);
  if(action==='test')return startTest();
  if(action==='category'||action==='due'){
    if(session||stories.active||finished||selectedPhase!==null)return;
    const selected=action==='due'?dueCards():categoryCards(button.dataset.category);if(!selected.length)return;
    session={mode:'learn',category:action==='due'?'Fällige Karten':button.dataset.category,ids:selected.map(c=>c.id),index:0,revealed:false,reviewedSteps:[],retrySteps:{}};persist();render();window.scrollTo(0,0);
    // Never hold the round behind a network request. Reconcile this same
    // session when newer data arrives, even if the request was already running.
    if(action==='due'&&!syncing)void sync();
    return;
  }
  if(action==='right'||action==='wrong')return grade(action==='right');
  if(!session)return;
  if(action==='resume-retry'){render();return;}
  if((session.retrySteps?.[session.index]||0)>Date.now()&&['flip','right','wrong'].includes(action))return;
  if(action==='flip'){
    if(session.mode==='test'&&session.revealed)return;
    session.revealed=!session.revealed;persist();render();
    if(session.revealed&&!progressFor(currentCard().id).first_seen_at){const actor=user.id;busy=true;try{const row=await markSeen(currentCard().id);if(user?.id===actor)acceptProgress(row);}catch{inform('Karte angezeigt, aber „angesehen“ konnte noch nicht gespeichert werden.',true);}finally{busy=false;if(user?.id===actor)render();runDeferred();}}return;
  }
  if(action==='next'||action==='prev'){stopSpeech();session.index=Math.max(0,Math.min(session.ids.length-1,session.index+(action==='next'?1:-1)));session.revealed=false;}
  if(action==='direction'){direction=direction==='de-pt'?'pt-de':'de-pt';session.revealed=false;}
  persist();render();
}
app.addEventListener('click',handleAction);
document.querySelector('#account').addEventListener('click',handleAction);
document.querySelector('#brand').addEventListener('click',event=>{event.preventDefault();if(user&&cards.length&&!busy)goHome();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)return sync(true);});
window.addEventListener('trainer-review-ack',({detail})=>{
 if(!user)return;
 if(detail.stale){inform('Lernstand auf anderem Gerät bereits aktualisiert.');void sync(true);return;}
 if(busy){refreshRequested=true;return;}
 const old=session;
 for(const row of detail.rows)acceptProgress(row);
 reconcile();
 if(old!==session||(!session&&!stories.active&&!finished))render();
});
window.addEventListener('trainer-review-confirmed',()=>sync(true));
window.addEventListener('focus',()=>sync(true));
window.addEventListener('pageshow',()=>sync(true));
window.addEventListener('online',()=>{sync(true);stories.sync();});
window.addEventListener('offline',updateStatus);
window.addEventListener('trainer-sync-status',updateStatus);
setInterval(sync,30000);
installPWA();
boot();
