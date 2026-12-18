import {loadProfile as cloudProfile,loadLearning as cloudLearning,syncProgress,importLegacy as cloudImport} from './backend.js';
import {readLocal,updateLocal} from './offline-db.js';
import {applyLocal,mergeSnapshot,acknowledge} from './offline-state.js';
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
export async function loadLearning(){
 const local=await readLocal();
 if(local.snapshot){signal({ready:true,pending:local.outbox.length,lastSync:local.lastSync,connection:offline()?'Offline':'Online'});return local.snapshot;}
 return synchronize(true);
}
export async function synchronize(force=false){
 if(inFlight)return inFlight;
 if(offline()){signal({connection:'Offline'});return (await readLocal()).snapshot;}
 if(!force&&Date.now()<retryAt)return (await readLocal()).snapshot;
 inFlight=(async()=>{
  signal({connection:'Synchronisiere…',error:''});
  try{
   const profile=await cloudProfile();
   // Retired rule cards must not block the upload of unrelated offline work.
   await updateLocal(state=>{
    state.outbox=state.outbox.filter(op=>![379,380].includes(op.progress.flashcard_id)&&!(op.progress.flashcard_id===378&&Date.parse(op.progress.updated_at)<Date.parse('2026-10-24T23:47:27.251239Z')));
   });
   let local=await readLocal();
   while(local.outbox.length){
    const batch=local.outbox.slice(0,100),results=await syncProgress(batch);
    if(!Array.isArray(results)||results.length!==batch.length||results.some((r,i)=>r.op_id!==batch[i].op_id||r.progress?.user_id!==SINGLE_USER.id))throw Error('Abgleich nicht bestätigt.');
    await updateLocal(state=>acknowledge(state,results));
    local=await readLocal();
   }
   const remote=await cloudLearning();verify(remote);
   const snapshot=await updateLocal(state=>{
    state.profile=profile;state.lastSync=new Date().toISOString();
    if(remote.server_time)state.clockOffset=Date.parse(remote.server_time)-Date.now();
    return mergeSnapshot(state,remote);
   });
   local=await readLocal();failures=0;retryAt=0;
   signal({connection:'Online',pending:local.outbox.length,ready:true,lastSync:local.lastSync,error:''});
   return snapshot;
  }catch(error){
   failures++;retryAt=Date.now()+Math.min(120000,5000*2**Math.min(failures,5));
   const local=await readLocal();
   signal({connection:offline()?'Offline':'Online',pending:local.outbox.length,ready:!!local.snapshot,error:error.status===401||error.status===403?'Online-Abgleich benötigt erneut den privaten Work-Zugang.':'Abgleich ausstehend – lokal gespeichert.'});
   if(!local.snapshot)throw error;return local.snapshot;
  }
 })().finally(()=>{inFlight=null;});
 return inFlight;
}
async function save(action){
 const row=await updateLocal(state=>applyLocal(state,action));
 const local=await readLocal();signal({pending:local.outbox.length});
 return row;
}
export const markSeen=id=>save({id,kind:'seen',eventId:crypto.randomUUID()});
export const reviewCard=(id,correct,eventId,testId)=>save({id,correct,eventId,testId});
export async function importLegacy(...args){if(offline())throw Error('Für die Übernahme alter Daten bitte online gehen.');await synchronize(true);return cloudImport(...args);}
export async function saveUI(value){await updateLocal(state=>{state.ui=value;});}
export async function loadUI(){return (await readLocal()).ui;}
