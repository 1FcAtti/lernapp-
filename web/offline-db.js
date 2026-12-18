import {SINGLE_USER} from './config.js';
import {emptyState} from './offline-state.js';
const DB_NAME='portugues-offline-'+SINGLE_USER.id;
let opening;
function open(){
 if(!opening)opening=new Promise((resolve,reject)=>{
  const request=indexedDB.open(DB_NAME,1);
  request.onupgradeneeded=()=>request.result.createObjectStore('state');
  request.onerror=()=>{opening=null;reject(request.error);};
  request.onblocked=()=>{opening=null;reject(Error('Bitte andere App-Tabs schließen und erneut öffnen.'));};
  request.onsuccess=()=>{request.result.onversionchange=()=>{request.result.close();opening=null;};resolve(request.result);};
 });
 return opening;
}
// A single read/write transaction prevents lost updates between tabs and sync.
export async function updateLocal(mutator,key='adrian'){
 const db=await open();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('state','readwrite'),store=tx.objectStore('state');let result;
  tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Lokales Speichern fehlgeschlagen.'));
  const req=store.get(key);
  req.onsuccess=()=>{try{const state=req.result||emptyState();result=mutator(state);store.put(state,key);}catch(error){tx.abort();reject(error);}};
 });
}
export async function readLocal(key='adrian'){
 const db=await open();
 return new Promise((resolve,reject)=>{const tx=db.transaction('state','readonly'),req=tx.objectStore('state').get(key);req.onsuccess=()=>resolve(req.result||emptyState());req.onerror=()=>reject(req.error);});
}
