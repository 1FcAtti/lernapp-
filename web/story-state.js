import {readLocal,updateLocal} from './offline-db.js';
import {lemmaKey,wordExists,tokens,clean} from './story-lexicon.js';

// One independent record in the existing store. No version change or deletion during PWA updates.
const record='reader-v1';
export const emptyLibrary=()=>({stories:[],words:[],pending:[],draft:null});
export const localLibrary=async()=>(await readLocal(record)).library||emptyLibrary();
export const editLibrary=fn=>updateLocal(s=>{const lib=s.library??=emptyLibrary();fn(lib);return lib;},record);
export function replay(lib,{kind,item}){
 if(kind==='save'&&!lib.stories.some(s=>s.id===item.id))lib.stories.unshift(item);
 if(kind==='delete')lib.stories=lib.stories.filter(s=>s.id!==item.id);
 if(kind==='remember'&&!lib.words.some(w=>lemmaKey(w.lemma)===lemmaKey(item.lemma)))lib.words.unshift(item);
 if(kind==='forget')lib.words=lib.words.filter(w=>w.id!==item.id);
}
export function enqueue(lib,kind,item,index){
 if(kind==='remember'&&(wordExists(item.lemma,index)||lib.words.some(w=>lemmaKey(w.lemma)===lemmaKey(item.lemma))))return false;
 if(kind==='save'&&lib.stories.some(s=>s.id===item.id))return false;
 const op={op:'change',id:crypto.randomUUID(),kind,item};
 replay(lib,op);lib.pending.push(op);return true;
}
export function replaceRemote(lib,remote){
 lib.stories=remote.stories;lib.words=remote.words;
 for(const op of lib.pending)replay(lib,op);
}
// Interrupted writes are replayed with the same receipt. Never queue a generation or an import.
export async function reconcile(call){
 let state=await localLibrary();
 while(state.pending.length){
  const first=state.pending[0];
  await call(first);
  state=await editLibrary(lib=>{lib.pending=lib.pending.filter(o=>o.id!==first.id);});
 }
 const remote=await call({op:'library'});
 return editLibrary(lib=>replaceRemote(lib,remote));
}
export async function api(payload){
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),['story','cards','example'].includes(payload.op)?115000:26000);
 try{
  const res=await fetch('/api/stories',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:ctrl.signal});
  let data;try{data=await res.json();}catch{throw Error('Der Geschichtenbereich ist gerade nicht erreichbar.');}
  if(!res.ok)throw Object.assign(Error(data.message||'Die Anfrage ist fehlgeschlagen.'),{status:res.status});
  return data;
 }catch(e){
  if(e.name==='AbortError'||e instanceof TypeError)throw Error('Keine Verbindung. Bitte später erneut versuchen.');
  throw e;
 }finally{clearTimeout(timer);}
}
export function sentenceAt(text,at){
 const left=text.slice(0,at).split(/[.?!\n]/u).at(-1);
 const right=text.slice(at).match(/^[^.!?\n]*[.!?]?/u)?.[0]||'';
 return (left+right).trim().replace(/^[“”«»\s]+|[“”«»\s]+$/g,'').slice(0,800);
}
// A hand-written reading sample also works before API setup, with the same live card matching.
const sample="A chave na mesa\nHoje de manhã, fui à padaria com um amigo. A gente queria tomar um café antes de ir à praia. Quando ele foi pagar, vi uma chave na mesa.\n\n“É sua?”, perguntei. Ele disse que não. Peguei a chave. Ela parecia muito com a minha! Abri a mochila e procurei em todos os cantos. Nada. Era mesmo a chave da minha casa!\n\nMas como ela foi parar ali? Meu amigo começou a rir. “Você tirou a chave da mochila quando pegou o celular. Eu vi!”\n\nGuardei a chave e fomos à praia. No caminho, meu amigo parou. “E agora? Onde eu guardei o meu celular?”";
const gloss={
 chave:'Schlüssel',mesa:'Tisch',hoje:'heute',manhã:'Morgen',fui:'ir|gehen',padaria:'Bäckerei',amigo:'Freund',queria:'querer|wollen',tomar:'trinken',café:'Kaffee',antes:'vorher',ir:'gehen',praia:'Strand',foi:'ir|gehen',pagar:'bezahlen',vi:'ver|sehen',é:'ser|sein',perguntei:'perguntar|fragen',disse:'dizer|sagen',peguei:'pegar|nehmen',parecia:'parecer|ähneln',abri:'abrir|öffnen',mochila:'Rucksack',procurei:'procurar|suchen',cantos:'canto|Ecke',nada:'nichts',era:'ser|sein',mesmo:'wirklich',casa:'Haus',parar:'landen / anhalten',começou:'começar|anfangen',rir:'lachen',tirou:'tirar|herausnehmen',pegou:'pegar|nehmen',celular:'Handy',guardei:'guardar|wegpacken',fomos:'ir|gehen',caminho:'Weg',parou:'parar|anhalten',agora:'jetzt'
};
export function sampleStory(){
 const [title,...rest]=sample.split('\n'),text=rest.join('\n');
 const words=Object.entries(gloss).map(([form,value])=>{const [a,b]=value.split('|');return {form:clean(form),lemma:b?a:form,german:b||a};});
 return {id:'25ca9fdb-9a66-4e85-ac8e-846ac8040e6a',title,text,words,count:tokens(text).length,topic:'Beispiel',created_at:new Date().toISOString()};
}
