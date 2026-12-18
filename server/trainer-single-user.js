// JSON backend only. HTML/frontend stays in Work Sites.
// A random server-to-server secret is held only in the Sites secret environment.
const EXPECTED_TOKEN_DIGEST='xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx';
const FIXED_USER_ID='00000000-0000-4000-8000-000000000000';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
async function authorized(req){
  const token=req.headers.get('X-Trainer-Key');if(!token||token.length!==64)return false;
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,'0')).join('');
  let difference=0;for(let i=0;i<digest.length;i++)difference|=digest.charCodeAt(i)^EXPECTED_TOKEN_DIGEST.charCodeAt(i);
  return difference===0;
}
async function db(path,body){
  const secretKeys=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}');
  const key=secretKeys.default||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if(!key)throw Error('Backend unavailable');
  const headers={'Content-Type':'application/json',apikey:key};
  if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key;
  const response=await fetch(Deno.env.get('SUPABASE_URL')+'/rest/v1/'+path,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  const data=await response.json();if(!response.ok)throw Object.assign(new Error('Database request failed'),{status:response.status,code:data.code});return data;
}
async function rows(table,order,owned=false){
  const all=[];
  for(let offset=0;;offset+=1000){
    const params=new URLSearchParams({select:'*',order:order+'.asc',offset:String(offset),limit:'1000'});
    if(owned)params.set('user_id','eq.'+FIXED_USER_ID);
    const data=await db(table+'?'+params);all.push(...data);if(data.length<1000)return all;
  }
}
export async function handler(req){
  if(!await authorized(req))return json({message:'Unauthorized'},401);
  if(req.method!=='POST')return json({message:'Method not allowed'},405);
  try{
    const text=await req.text();if(text.length>262144)return json({message:'Request too large'},413);
    const {action,payload={}}=JSON.parse(text);
    if(!payload||typeof payload!=='object'||Array.isArray(payload))return json({message:'Invalid request'},400);
    if(action==='profile'){
      const profile=await db('rpc/single_user_profile',{});
      if(profile.id!==FIXED_USER_ID)throw Error('Identity mismatch');
      return json(profile);
    }
    if(action==='learning'){
      const [cards,progress,events,imports]=await Promise.all([rows('flashcards','id'),rows('user_flashcard_progress','flashcard_id',true),rows('user_review_events','event_id',true),rows('user_legacy_imports','source_key',true)]);
      return json({cards,progress,events,imports,server_time:new Date().toISOString()});
    }
    if(action==='sync'){
      if(!Array.isArray(payload.changes)||payload.changes.length>100||payload.changes.some(c=>!uuid(c.op_id)||!['seen','review'].includes(c.kind)||!Number.isSafeInteger(c.progress?.flashcard_id)||(c.kind==='review'&&typeof c.correct!=='boolean')||(c.test_id!=null&&!uuid(c.test_id))))return json({message:'Invalid sync'},400);
      return json(await db('rpc/sync_offline_progress',{p_changes:payload.changes}));
    }
    if(action==='seen'||action==='review'){
      if(!Number.isSafeInteger(payload.id))return json({message:'Invalid card'},400);
      if(action==='seen')return json(await db('rpc/mark_flashcard_seen',{p_flashcard_id:payload.id}));
      if(typeof payload.correct!=='boolean'||!uuid(payload.eventId)||(payload.testId!=null&&!uuid(payload.testId)))return json({message:'Invalid review'},400);
      return json(await db('rpc/review_flashcard',{p_flashcard_id:payload.id,p_correct:payload.correct,p_event_id:payload.eventId,p_test_id:payload.testId||null}));
    }
    if(action==='import'){
      if(typeof payload.sourceKey!=='string'||!Array.isArray(payload.seenIds)||!payload.seenIds.every(Number.isSafeInteger)||!Array.isArray(payload.history))return json({message:'Invalid import'},400);
      return json(await db('rpc/import_legacy_progress',{p_source_key:payload.sourceKey,p_seen_ids:payload.seenIds,p_history:payload.history}));
    }
    return json({message:'Unknown action'},404);
  }catch(error){return json({message:'Lernstand konnte nicht verarbeitet werden. Bitte erneut versuchen.',code:error.code},error.status===400||error instanceof SyntaxError?400:502);}
}
export {authorized,json,uuid,db,rows,FIXED_USER_ID};
if(import.meta.main)Deno.serve(handler);
