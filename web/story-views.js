import {inspectText,distribution,lemmaKey,LEVELS} from './story-lexicon.js';
export const esc=s=>String(s??'').replace(/[<>&"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const button=(op,label,cl='text-button',extra='')=>`<button type="button" data-story="${op}" class="${cl}" ${extra}>${label}</button>`;
const off=v=>v?'disabled':'';
const sizes=[[100,'Kurz'],[200,'Mittel'],[350,'Lang']];
const topics=['Zufall','Alltag in Brasilien','Reisen','Freunde','Freizeit'];
const wordStatus=w=>w.ambiguous?'Mehrere Bedeutungen':w.kind==='mastered'?'Abgeschlossen':w.id?'Phase '+w.phase:w.kind==='grammar'?'Funktionswort':'Neues Wort';
const fmt=d=>new Date(d).toLocaleDateString('de-DE',{day:'numeric',month:'short',year:'numeric'});
const label={presente:'Präsens',perfeito:'Pretérito Perfeito',imperfeito:'Pretérito Imperfeito'};
const colors={mastered:'Abgeschlossen',high:'Phase 4–6',early:'Phase 1–3',new:'Neu'};
export function pairBox(status,offline){
 if(offline)return '<p class="s-muted">Offline · Du kannst gespeicherte Geschichten lesen und Wörter merken.</p>';
 if(!status)return '<p class="s-muted">Verbindung wird geprüft …</p>';
 if(!status.configured)return '<p class="s-muted">Die KI ist noch nicht eingerichtet. Mit der Beispielgeschichte kannst du schon lesen und Wörter auf diesem Gerät merken.</p>';
 if(!status.paired)return `<form id="s-pair" class="s-setup"><label for="s-code">Gerät einmal freigeben</label><p>Dein privater Gerätecode schützt Geschichten und KI-Aufrufe.</p><input id="s-code" type="password" autocomplete="off" placeholder="Gerätecode" maxlength="512" required><button class="secondary full">Gerät freigeben</button></form>`;
 if(!status.ai)return '<p class="s-muted">Deine Geschichten werden abgeglichen. Für neue Texte fehlt noch der KI-Zugang.</p>';
 return '';
}
export function libraryView({lib,length,topic,difficulty='easy',enabled,setup}){
 return `<h1>Geschichten</h1><div class="s-paper">
 <h2>Neue Geschichte</h2><h3 class="s-field">Länge</h3><div class="s-sizes" role="group" aria-label="Länge">${sizes.map(([n,t])=>button('length',t+'<small>ca. '+n+' Wörter</small>','s-size',`data-n="${n}" aria-pressed="${length===n}"`)).join('')}</div>
 <h3 class="s-field">Schwierigkeit</h3>
 <div class="s-sizes" role="group" aria-label="Schwierigkeit">${Object.entries(LEVELS).map(([key,l])=>button('level',l.label+'<small>ca. '+l.fresh+' % neu</small>','s-size',`data-level="${key}" aria-pressed="${difficulty===key}"`)).join('')}</div>
 <label class="s-topic">Thema<select id="s-topic">${topics.map(t=>`<option ${topic===t?'selected':''}>${t}</option>`).join('')}</select></label>
 ${button('generate','Geschichte erstellen','primary full',off(!enabled))}${setup}
 </div><div class="s-quick">${button('sample','Beispiel lesen','text-button')}<small>105 Wörter · ohne KI</small></div>
 <h2 class="s-section">Gespeichert <span>${lib.stories.length}</span></h2>
 ${lib.stories.length?lib.stories.map(s=>`<div class="s-list-row">${button('read',`<strong lang="pt-BR">${esc(s.title)}</strong><small>${fmt(s.created_at)} · ${Number(s.count)} Wörter</small>`,'s-read',`data-id="${esc(s.id)}"`)}${button('delete','Löschen','text-button s-delete',`data-id="${esc(s.id)}" aria-label="Geschichte löschen: ${esc(s.title)}"`)}</div>`).join(''):'<p class="s-muted">Deine gespeicherten Geschichten kannst du hier auch offline lesen.</p>'}`;
}
export function readerView(doc,index,rows,lib){
 const all=doc.title+'\n'+doc.text,tags=inspectText(all,doc.words,index,rows,doc.expressions);
 const stats=distribution(tags.filter(w=>w.at>doc.title.length));
 function mark(start,end){
  let out='',at=start;
  for(const [i,w] of tags.entries()){
   if(w.at<start||w.at>=end)continue;
   out+=esc(all.slice(at,w.at))+button('word',esc(w.form),'s-token c-'+w.kind,'data-n="'+i+'"');
   at=w.at+w.form.length;
  }
  return out+esc(all.slice(at,end));
 }
 const saved=lib.stories.some(s=>s.id===doc.id);
 const level=LEVELS[doc.difficulty];
 const deviation=level?(doc.newPercent??stats.percent.new)-level.fresh:0;
 const note=deviation>=8?'Diese Geschichte enthält mehr neue Wörter als geplant.':deviation<=-8?'Diese Geschichte enthält weniger neue Wörter als geplant.':'';
 const html=`<div class="s-quick"><small>${esc(doc.topic)}${level?' · '+esc(level.label):''} · ${Number(doc.count)} Wörter</small>${button('save',saved?'✓ Gespeichert':'Speichern','text-button',off(saved))}</div>
 <article class="s-copy"><h1 lang="pt-BR">${mark(0,doc.title.length)}</h1>
 <div class="s-key">${Object.entries(colors).map(([k,name])=>`<span class="c-${k}">${name} ${stats.percent[k]} %</span>`).join('')}</div>
 ${note?`<div class="s-deviation">${note}</div>`:''}
 <p lang="pt-BR">${mark(doc.title.length+1,all.length)}</p></article><small class="s-muted">Tippe auf ein Wort für die Übersetzung. Die Anteile zählen Inhaltswörter im Text.</small>
 <aside id="s-popup" class="s-popup" aria-live="polite" aria-label="Wortinfo" hidden></aside>`;
 return {tags,html,all};
}
export function popupView(w,lib){
 const has=x=>lib.words.some(t=>lemmaKey(t.lemma)===lemmaKey(x.lemma));
 const found=has(w);
 return `<div class="s-row"> <strong lang="pt-BR">${esc(w.lemma)}</strong>${button('dismiss','×','s-x','aria-label="Schließen"')}</div>
 <div>${esc(w.german||'Übersetzung noch nicht verfügbar')}</div>
 ${w.kind==='new'&&!w.german&&!found?'<input id="s-translation" type="text" maxlength="160" placeholder="Deutsch ergänzen" aria-label="Eigene Übersetzung zum Merken" required>':''}
 <div class="s-row"><small class="c-${w.kind}">${wordStatus(w)}</small>
 ${w.kind==='new'?button('remember',found?'✓ Gemerkt':'+ Merken','s-remember',off(found)):''}</div>
 ${w.example?`<p lang="pt-BR">${esc(w.example)}</p>`:''}${w.phrase?`<p><b lang="pt-BR">${esc(w.phrase.lemma)}</b> · ${esc(w.phrase.german)}</p>${button('remember-phrase',has(w.phrase)?'✓ Wendung gemerkt':'+ Wendung merken','text-button',off(has(w.phrase)))}`:''}`;
}
export function listView({lib,enabled,setup,selected,index}){
 const n=selected.size;
 return `<h1>Vokabel-Merkliste</h1><p class="s-muted">Erst nach deiner Bestätigung werden Wörter zu Lernkarten.</p>
 ${lib.draft?button('preview','Vorschau fortsetzen · '+lib.draft.cards.length,'secondary full'):''}
 ${lib.words.length?`<div class="s-row">${button('all',n?'Auswahl aufheben':'Alle auswählen')}<small>${n} ausgewählt</small></div>
 ${lib.words.map(w=>{const known=index.map.has(lemmaKey(w.lemma))||index.phrases.has(lemmaKey(w.lemma));return `<div class="s-list-row"><label class="s-check"><input type="checkbox" data-select="${esc(w.id)}" ${off(known)} ${selected.has(w.id)?'checked':''}><span><strong lang="pt-BR">${esc(w.lemma)}</strong><span>${esc(w.german)}</span>${w.sentence?`<small lang="pt-BR">${esc(w.sentence)}</small>`:''}${known?'<small>Bereits als Karte vorhanden</small>':''}</span></label>${button('forget','×','s-x',`data-id="${esc(w.id)}" aria-label="${esc(w.lemma)} entfernen"`)}</div>`;}).join('')}
 ${setup}<div class="s-stick">${button('create','Karteikarten erstellen'+(n?' · '+n:''),'primary full',off(!n||!enabled||n>60))}${n>60?'<small>Pro Vorschau bis zu 60 Wörter auswählen.</small>':n>12?'<small>In '+Math.ceil(n/12)+' KI-Anfragen aufgeteilt.</small>':''}</div>`:'<div class="s-paper"><h2>Hier ist noch Platz.</h2><p>Tippe in einer Geschichte auf ein rotes Wort und dann auf „+ Merken“.</p>'+button('sample','Beispiel lesen','secondary full')+'</div>'}`;
}

export function previewView({lib,enabled,canImport}){
 const draft=lib.draft,n=draft.cards.filter(c=>!c.excluded).length;
 return `<h1>Vorschau</h1><p class="s-muted">Bearbeite die Beispiele oder entferne den Haken. Nur ausgewählte Karten starten in Phase 1.</p>
 ${draft.cards.map((c,i)=>`<section class="s-paper s-edit"><label class="s-check"><input type="checkbox" data-include="${i}" ${c.excluded?'':'checked'}><span><small>${esc(c.category)}</small><strong>${esc(c.german)}</strong><span lang="pt-BR">${esc(c.portuguese)}</span></span></label>
 ${c.conjugation.length?`<div class="conjugation"><h3>Präsens</h3><dl>${c.conjugation.map(f=>`<div><dt>${esc(f.pronoun)}</dt><dd>${esc(f.form)}</dd></div>`).join('')}</dl></div>`:''}
 ${c.examples.map((e,j)=>`<div class="s-example"><div class="s-row"><small>${esc(label[e.tense])}</small>${button('redo','Beispiel neu erstellen','text-button',`data-n="${i}" data-j="${j}" ${off(!enabled)}`)}</div>
 ${['pt','de'].map(lang=>`<textarea lang="${lang==='pt'?'pt-BR':'de'}" data-field="${lang}" data-i="${i}" data-j="${j}" aria-label="${lang==='pt'?'Portugiesisch':'Deutsch'} · ${esc(c.portuguese)} · ${j+1}" maxlength="400" rows="2">${esc(e[lang])}</textarea>`).join('')}</div>`).join('')}</section>`).join('')}
 <div class="s-stick">${button('confirm','Alle hinzufügen · '+n,'primary full',off(!n||!canImport))}</div>`;
}
