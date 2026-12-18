import {SINGLE_USER} from './config.js';
// Same-origin private Sites API. No Auth client or browser-held backend credentials.
async function request(action,body){
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),25000);
  try{
    const encoded=body===undefined?undefined:JSON.stringify(body);
    const keepalive=action==='sync'&&encoded.length<48000;
    const response=await fetch('/api/'+action,{keepalive,method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:encoded,signal:controller.signal});
    const data=await response.json();
    if(!response.ok)throw Object.assign(new Error(data.message||'Supabase-Anfrage fehlgeschlagen'),{status:response.status,code:data.code});
    return data;
  }finally{clearTimeout(timeout);}
}
export async function loadProfile(){
  const profile=await request('profile');
  if(profile?.id!==SINGLE_USER.id||profile?.username!==SINGLE_USER.username)throw Error('Die feste Benutzer-ID stimmt nicht mit Supabase überein.');
  return profile;
}
export async function loadLearning(){
  const snapshot=await request('learning');
  if([...(snapshot.progress||[]),...(snapshot.events||[]),...(snapshot.imports||[])].some(row=>row.user_id!==SINGLE_USER.id))throw Error('Unerwartete Benutzer-ID in Supabase.');
  return snapshot;
}
export const syncProgress=changes=>request('sync',{changes});
async function mutation(action,params){const data=await request(action,params);const row=Array.isArray(data)?data[0]:data;if(row?.user_id&&row.user_id!==SINGLE_USER.id)throw Error('Unerwartete Benutzer-ID');return row;}
export const markSeen=id=>mutation('seen',{id});
export const reviewCard=(id,correct,eventId,testId)=>mutation('review',{id,correct,eventId,testId:testId||null});
export const importLegacy=(sourceKey,seenIds,history)=>mutation('import',{sourceKey,seenIds,history});
