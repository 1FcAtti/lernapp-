import {makeIndex,wordExists} from './story-lexicon.js';
import {localLibrary,emptyLibrary,editLibrary,enqueue,api,reconcile,sentenceAt,sampleStory} from './story-state.js';
import {pairBox,libraryView,readerView,popupView,listView,previewView,esc} from './story-views.js';

const online=()=>navigator.onLine!==false;
const uid=()=>crypto.randomUUID();
export function createStories({app,snapshot,home,refresh,notify}){
 let active=false,screen='library',status=null,busy='',offline=false,lib=emptyLibrary(),inFlight=null;
 let doc,reader,current=-1,topic='Zufall',length=100,difficulty='easy',selection=new Set(),index,base;
 let previous='library',syncMessage='',lastView='',rev=0;
 function lexicon(){
  const {cards}=snapshot();
  if(base!==cards){base=cards;index=makeIndex(cards);}
  return index;
 }
 function toast(msg,err=false){if(active)notify(msg,err);}
 function showWord(n){
  const el=app.querySelector('#s-popup');if(!el)return;
  if(current>=0)app.querySelector('.s-picked')?.classList.remove('s-picked');
  current=n;const w=reader.tags[n];
  el.hidden=!w;
  if(!w){el.replaceChildren();return;}
  const b=app.querySelector('.s-token[data-n="'+n+'"]');
  b?.classList.add('s-picked');el.innerHTML=popupView(w,lib);
  if(b){
   const r=b.getBoundingClientRect(),height=el.offsetHeight;
   el.style.top=(r.top>height+16?Math.max(8,r.top-height-10):Math.min(innerHeight-height-12,r.bottom+10))+'px';
   el.style.left=Math.max(10,Math.min(innerWidth-el.offsetWidth-10,r.left+(r.width-el.offsetWidth)/2))+'px';
  }
 }
 function render(force=false){
  if(!active)return;
  if(!force&&(busy||app.contains(document.activeElement)&&document.activeElement.matches('textarea,input,select')))return;
  const connected=online()&&!offline,canImport=connected&&status?.paired,enabled=canImport&&status?.ai;
  const setup=pairBox(status,!connected);
  const data={lib,topic,length,difficulty,canImport,enabled,setup,selected:selection,index:lexicon()};
  let content;
  if(screen==='reader'){
   reader=readerView(doc,index,snapshot().progressRows,lib);content=reader.html;
  }else if(screen==='list')content=listView(data);
  else if(screen==='preview'&&lib.draft)content=previewView(data);
  else content=libraryView(data);
  const toList=screen==='reader'||screen==='library';
  const html=`<div class="study-shell story-area"><nav class="s-row"><button class="text-button" data-story="back">${screen==='library'?'Startseite':screen==='preview'?'Merkliste':screen==='list'&&previous==='reader'?'Zur Geschichte':'Geschichten'}</button>
  ${toList?`<button class="text-button" data-story="list">Vokabel-Merkliste · ${lib.words.length}</button>`:'<button class="text-button" data-story="library">Geschichten</button>'}</nav>
  ${busy?`<div class="s-busy" role="status">${esc(busy)}</div>`:''}
  <div ${busy?'inert aria-busy="true"':''}>${content}</div>
  ${syncMessage||lib.pending.length?`<div class="s-row s-note"><small>${esc(syncMessage||'Auf diesem Gerät gespeichert · Abgleich ausstehend')}</small><button class="text-button" data-story="sync">Abgleichen</button></div>`:''}</div>`;
  if(!force&&lastView===html)return;
  lastView=html;app.innerHTML=html;
  if(screen==='reader'&&current>=0)showWord(current);
 }
 function go(page){
  screen=page;current=-1;toast('');render(true);window.scrollTo(0,0);
 }
 async function sync(){
  if(inFlight)return inFlight;
  if(!online()){offline=true;render();return;}
  inFlight=(async()=>{
   try{
    status=await api({op:'status'});offline=false;syncMessage='';
    if(status.paired){
     lib=await reconcile(api);
     const ids=new Set(lib.words.map(w=>w.id));
     selection=new Set([...selection].filter(id=>ids.has(id)));
    }
   }catch(e){
    offline=true;syncMessage='Abgleich ausstehend. Deine lokalen Daten bleiben erhalten.';
    if(e.status===401)status=null;
   }finally{inFlight=null;render();}
  })();return inFlight;
 }
 async function resume(){
  try{
   const local=await localLibrary();
   if(local.pending.length||active)await sync();
  }catch{toast('Geschichten konnten nicht geladen werden.',true);}
 }
 async function change(kind,item){
  const idx=lexicon();
  lib=await editLibrary(l=>enqueue(l,kind,item,idx));
  render(true);
  if(online()&&status?.paired){
   if(inFlight)await inFlight;
   await sync();
  }
 }
 async function saveDraft(draft){
  const copy=structuredClone(draft),serial=++rev;
  lib.draft=copy;
  const updated=await editLibrary(l=>{l.draft=copy;});
  if(serial===rev)lib=updated;
 }
 async function run(label,fn){
  if(busy)return;
  busy=label;toast('');render(true);
  try{await fn();}
  catch(e){
   if(e.status===401&&status)status.paired=false;
   toast(e.message||'Bitte versuche es später erneut.',true);
  }finally{busy='';render(true);}
 }
 async function checkReady(){
  await sync();
  if(!online()||offline||!status?.paired||lib.pending.length)throw Error('Bitte gehe online und gleiche die Merkliste ab.');
 }
 async function createDraft(){
  if(!selection.size||selection.size>60)return;
  if(lib.draft&&!confirm('Vorhandene Vorschau durch neue Vorschläge ersetzen?'))return;
  const ids=[...selection];
  await run('Kartenvorschläge werden vorbereitet …',async()=>{
   await checkReady();
   const cards=[];
   for(let i=0;i<ids.length;i+=12){
    busy='Vorschau · '+(i/12+1)+' von '+Math.ceil(ids.length/12);render(true);
    const result=await api({op:'cards',id:uid(),ids:ids.slice(i,i+12),offset:i});
    cards.push(...result.cards);
    await saveDraft({id:uid(),cards});
   }
   selection.clear();go('preview');
  });
 }
 async function confirmDraft(){
  const draft=lib.draft,cards=draft?.cards.filter(c=>!c.excluded);
  if(!cards?.length)return;
  if(cards.some(c=>c.examples.some(e=>e.pt.trim().length<2||e.de.trim().length<2)))throw Error('Bitte alle ausgewählten Beispiele auf Portugiesisch und Deutsch ausfüllen.');
  await run('Deine Auswahl wird geprüft …',async()=>{
   await checkReady();
   const result=await api({op:'confirm',id:draft.id,cards});
   const done=new Set(result.added.map(a=>a.word));
   const remaining=draft.cards.filter(c=>!done.has(c.id)&&c.excluded);
   lib=await editLibrary(l=>{
    l.words=l.words.filter(w=>!done.has(w.id));
    l.draft=remaining.length?{id:uid(),cards:remaining}:null;
   });
   selection.clear();await Promise.allSettled([refresh(),sync()]);go('list');
   toast(done.size+' in Phase 1 hinzugefügt.'+(result.skipped.length?' '+result.skipped.length+' bereits vorhanden oder entfernt.':''));
  });
 }

 async function action(button){
  const {story:op,id,n,j}=button.dataset;
  if(busy)return;
  if(op==='back'){
   if(screen==='library')return home();
   return go(screen==='preview'?'list':screen==='list'?previous:'library');
  }
  if(op==='library')return go('library');
  if(op==='list'){previous=screen==='reader'?'reader':'library';return go('list');}
  if(op==='preview'&&lib.draft)return go('preview');
  if(op==='level'){difficulty=button.dataset.level;return render(true);}
  if(op==='length'){length=Number(n);return render(true);}
  if(op==='sync')return sync();
  if(op==='sample'||op==='read'){
   doc=op==='sample'?sampleStory():lib.stories.find(s=>s.id===id);
   if(doc)go('reader');return;
  }
  if(op==='generate')return run('Deine Geschichte entsteht …',async()=>{
   await refresh();
   doc=await api({op:'story',id:uid(),topic,length,difficulty});
   go('reader');
  });
  if(op==='word')return showWord(current===Number(n)?-1:Number(n));
  if(op==='dismiss')return showWord(-1);
  if(op==='save')return change('save',doc);
  if(op==='delete'&&confirm('Diese Geschichte löschen? Gemerkte Wörter bleiben erhalten.'))return change('delete',{id});
  if(op==='remember'||op==='remember-phrase'){
   const t=reader.tags[current],w=op==='remember-phrase'?t?.phrase:t;
   if(!w||(op==='remember'&&w.kind!=='new'))return;
   const field=app.querySelector('#s-translation');
   const german=w.german||field?.value.trim();
   if(!german){field?.focus();field?.reportValidity();return;}
   return change('remember',{id:uid(),lemma:w.lemma,german,sentence:sentenceAt(reader.all,t.at),created_at:new Date().toISOString()});
  }
  if(op==='forget'){
   selection.delete(id);
   if(lib.draft?.cards.some(c=>c.id===id)){
    const cards=lib.draft.cards.filter(c=>c.id!==id);
    await saveDraft(cards.length?{id:uid(),cards}:null);
   }
   return change('forget',{id});
  }
  if(op==='all'){
   selection=selection.size?new Set():new Set(lib.words.filter(w=>!wordExists(w.lemma,lexicon())).map(w=>w.id));return render(true);
  }
  if(op==='create')return createDraft();
  if(op==='redo')return run('Ein neues Beispiel wird erstellt …',async()=>{
   const draft=lib.draft,card=draft.cards[Number(n)];
   const e=await api({op:'example',id:uid(),card,index:Number(j)});
   card.examples[Number(j)]=e;draft.id=uid();await saveDraft(draft);
  });
  if(op==='confirm')return confirmDraft();
 }
 const report=e=>toast(e.message||'Lokaler Speicher nicht verfügbar.',true);
 app.addEventListener('submit',e=>{
  if(!active||e.target.id!=='s-pair')return;
  e.preventDefault();const input=app.querySelector('#s-code'),code=input.value;input.value='';
  run('Gerät wird freigegeben …',async()=>{
   status=await api({op:'pair',code});await sync();
   if(!status?.paired)throw Error('Bitte Cookies für diese App erlauben.');
  });
 });
 app.addEventListener('click',e=>{
  if(!active)return;const b=e.target.closest('[data-story]');
  if(b&&!b.disabled){action(b).catch(report);return;}
  if(screen==='reader'&&!e.target.closest('#s-popup'))showWord(-1);
 });
 app.addEventListener('change',e=>{
  if(!active||busy)return;const el=e.target,d=el.dataset;
  if(el.id==='s-topic'){topic=el.value;return;}
  if(d.select){if(el.checked)selection.add(d.select);else selection.delete(d.select);render(true);}
  if(d.include!==undefined){
   lib.draft.cards[Number(d.include)].excluded=!el.checked;lib.draft.id=uid();
   saveDraft(lib.draft).then(()=>render(true)).catch(report);
  }
 });
 app.addEventListener('input',e=>{
  if(!active||busy||!e.target.dataset.field)return;
  const {i,j,field}=e.target.dataset;
  lib.draft.cards[i].examples[j][field]=e.target.value;lib.draft.id=uid();
  saveDraft(lib.draft).catch(report);
 });
 app.addEventListener('keydown',e=>{if(active&&screen==='reader'&&e.key==='Escape')showWord(-1);});
 window.addEventListener('scroll',()=>{if(active&&current>=0&&document.activeElement?.id!=='s-translation')showWord(-1);},{passive:true});
 window.addEventListener('offline',()=>{if(active){offline=true;render();}});
 window.addEventListener('focus',()=>{if(active&&!busy)sync();});
 return {
  get active(){return active;},
  async open(){
   try{lib=await localLibrary();active=true;offline=!online();go('library');await sync();}catch(e){notify('Lokaler Speicher nicht verfügbar.',true);}
  },
  close(){active=false;current=-1;selection.clear();},
  refreshView(){if(active&&screen!=='preview')render();},
  sync:resume,resume
 };
}
