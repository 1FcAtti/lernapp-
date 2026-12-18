import {loadProfile as cloudProfile,loadLearning as cloudLearning,syncProgress,importLegacy as cloudImport} from './backend.js';
import {readLocal,updateLocal} from './offline-db.js';
import {applyLocal,mergeSnapshot,acknowledge,offlinePreview} from './offline-state.js';
import {SINGLE_USER} from './config.js';
import {validCards} from './core.js';
let inFlight=null,retryAt=0,failures=0;
let stateInfo={connection:'Online',pending:0,ready:false,lastSync:null,error:''};
const offline=()=>globalThis.navigator?.onLine===false;
export const getSyncStatus=()=>({...stateInfo,connection:offline()?'Offline':stateInfo.connection});
function signal(info){stateInfo={...stateInfo,...info};globalThis.dispatchEvent?.(new CustomEvent('trainer-sync-status',{detail:getSyncStatus()}));}
function verify(snapshot){
 if(!validCards(snapshot.cards)||!Array.isArray(snapshot.progress)||!Array.isArray(snapshot.events)||!Array.isArray(snapshot.imports))throw Error('Ungültige Kartendaten.');
 if([...snapshot.progress,...snapshot.events,...snapshot.imports].some(p=>p.user_id!==SINGLE_USER.id))throw Error('Unerwartete Benutzer-ID.');
}
export async function loadProfile(){const local=await readLocal();return local.profile||cloudProfile();}
// Serialize writes within a tab. Supabase also deduplicates across tabs/devices.
// Only send intent and conflict metadata, never any client-computed SRS fields.
let writer=Promise.resolve();
// A second same-origin tab may regain focus before the first request commits.
// The signal contains no learning data; recipients always read from Supabase.
const reviews=typeof window!=='undefined'&&typeof BroadcastChannel!=='undefined'?
 new BroadcastChannel('portugues-review'):null;
if(reviews)reviews.onmessage=()=>window.dispatchEvent(new Event('trainer-review-confirmed'));
function flush(urgent){
 const job=writer.then(async()=>{
  let answer;
  for(;;){
   const batch=(await readLocal()).outbox.slice(0,100);
   if(!batch.length)return answer;
   const changes=batch.map(({op_id,kind,correct,test_id,parent_id,base_reviewed_at,progress:{flashcard_id,user_id,updated_at}})=>({
    op_id,kind,correct,test_id,parent_id,base_reviewed_at,progress:{flashcard_id,user_id,updated_at},
    clock:op_id===urgent?'server':'offline'
   }));
   const results=await syncProgress(changes);
   if(!Array.isArray(results)||results.length!==batch.length||results.some((r,i)=>
     r.op_id!==batch[i].op_id||r.progress?.user_id!==SINGLE_USER.id||
     r.progress.flashcard_id!==batch[i].progress.flashcard_id||!['duplicate','applied','stale'].includes(r.outcome)))
    throw Error('Abgleich nicht bestätigt.');
   await updateLocal(s=>acknowledge(s,results));
   if(batch.some(op=>op.kind==='review'))reviews?.postMessage('updated');
   answer=results.find(r=>r.op_id===urgent)||answer;
   if(batch.length<100)return answer;
  }
 });
 writer=job.catch(()=>{});
 return job;
}
async function cached(error){
 const local=await readLocal();
 const snapshot=local.outbox.some(op=>op.deferred)?await updateLocal(offlinePreview):local.snapshot;
 signal({connection:offline()?'Offline':'Online',pending:local.outbox.length,ready:!!snapshot,lastSync:local.lastSync,
  error:!error?'':error.status===401||error.status===403?'Online-Abgleich benötigt erneut den privaten Work-Zugang.':'Abgleich ausstehend – lokal gespeichert.'});
 if(!snapshot&&error)throw error;
 return snapshot;
}
export const loadLearning=()=>synchronize(true);
export async function synchronize(force=false){
 if(inFlight){
  if(!force)return inFlight;
  await inFlight;
  if(inFlight)return inFlight;
 }
 if(offline())return cached();
 if(!force&&Date.now()<retryAt)return (await readLocal()).snapshot;
 inFlight=(async()=>{
  signal({connection:'Synchronisiere…',error:''});
  try{
   // Retired rule cards must not block the upload of unrelated offline work.
   await updateLocal(state=>{
    state.outbox=state.outbox.filter(op=>![379,380].includes(op.progress.flashcard_id)&&!(op.progress.flashcard_id===378&&Date.parse(op.progress.updated_at)<Date.parse('2026-10-24T23:47:27.251239Z')));
   });
   await flush();
   const profile=await cloudProfile();
   const {revision}=await readLocal();
   const remote=await cloudLearning();verify(remote);
   const snapshot=await updateLocal(state=>{
    // Never roll back a newer ACK or download that landed while this GET ran.
    if(state.revision!==revision)return state.snapshot;
    state.revision=(revision||0)+1;
    state.profile=profile;state.lastSync=new Date().toISOString();
    if(remote.server_time)state.clockOffset=Date.parse(remote.server_time)-Date.now();
    return mergeSnapshot(state,remote);
   });
   const local=await readLocal();failures=0;retryAt=0;
   signal({connection:'Online',pending:local.outbox.length,ready:true,lastSync:local.lastSync,error:''});
   return snapshot;
  }catch(error){
   failures++;retryAt=Date.now()+Math.min(120000,5000*2**Math.min(failures,5));
   return cached(error);
  }
 })().finally(()=>{inFlight=null;});
 return inFlight;
}
async function save(action){
 const defer=!offline()&&action.kind!=='seen';
 const row=await updateLocal(state=>applyLocal(state,{...action,defer}));
 if(defer){
  signal({connection:'Synchronisiere…'});
  let ack;
  try{ack=await flush(action.eventId);}
  catch(error){
   const saved=await cached(error);
   return {...saved.progress.find(p=>p.flashcard_id===action.id),pendingSync:true};
  }
  const local=await readLocal();
  signal({connection:'Online',pending:local.outbox.length,lastSync:new Date().toISOString(),error:''});
  const confirmed=local.snapshot.progress.find(p=>p.flashcard_id===action.id);
  return {...confirmed,outcome:ack?.outcome,before:ack?.before};
 }
 const local=await readLocal();signal({pending:local.outbox.length});
 return action.kind==='seen'?row:{...row,pendingSync:true};
}
export const markSeen=id=>save({id,kind:'seen',eventId:crypto.randomUUID()});
export const reviewCard=(id,correct,eventId,testId,expected)=>save({id,correct,eventId,testId,expected});
export async function importLegacy(...args){if(offline())throw Error('Für die Übernahme alter Daten bitte online gehen.');await synchronize(true);return cloudImport(...args);}
export async function saveUI(value){await updateLocal(state=>{state.ui=value;});}
export async function loadUI(){return (await readLocal()).ui;}
