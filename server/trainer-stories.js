import {authorized,json,uuid,db,rows} from './trainer-single-user.js';
import {createContext,aiRequest,checkPreview,checkExample,prepareItems,validateStory,short,fail} from './story-engine.js';
import {wordExists,lemmaKey,LEVELS} from '../web/story-lexicon.js';

const enc=new TextEncoder();
async function sign(key,message){
 const secret=await crypto.subtle.importKey('raw',enc.encode(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const sig=await crypto.subtle.sign('HMAC',secret,enc.encode(message));
 return Array.from(new Uint8Array(sig),n=>n.toString(16).padStart(2,'0')).join('');
}
function same(a,b){
 if(typeof a!=='string'||a.length!==b.length)return false;
 let r=0;for(let i=0;i<b.length;i++)r|=a.charCodeAt(i)^b.charCodeAt(i);
 return r===0;
}
const receipt=(key,c)=>sign(key,'preview:'+JSON.stringify([c.id,c.german,c.portuguese,c.category,c.conjugation.map(f=>[f.form,f.pronoun,f.german]),c.examples.map(e=>e.tense)]));
async function verified(key,c){
 if(!uuid(c?.id)||!Array.isArray(c.conjugation)||!Array.isArray(c.examples)||!same(c.proof,await receipt(key,c)))fail('Die Vorschau ist nicht mehr gültig.',409);
 const examples=c.examples.map(e=>checkExample(e));
 if(new Set(examples.map(e=>e.pt.toLowerCase())).size!==examples.length)fail('Bitte unterschiedliche Beispiele eintragen.');
 return {id:c.id,category:c.category,portuguese:c.portuguese,german:c.german,conjugation:c.conjugation.map(({pronoun,form,german})=>({pronoun,form,german})),examples};
}
// Standard per-million USD prices. Unknown models log tokens only, never a guessed price.
// https://developers.openai.com/api/docs/models/gpt-5.4-mini (2026-12-17)
export function usageMetrics(model,usage){
 if(!Number.isSafeInteger(usage?.prompt_tokens)||!Number.isSafeInteger(usage?.completion_tokens))return null;
 const input=usage.prompt_tokens,output=usage.completion_tokens;
 const cached=Math.min(input,Math.max(0,Number(usage.prompt_tokens_details?.cached_tokens)||0));
 const usd=/^gpt-5\.4-mini(?:-\d{4}-\d{2}-\d{2})?$/.test(model)
  ?Number((((input-cached)*.75+cached*.075+output*4.5)/1e6).toFixed(8)):null;
 return {event:'trainer_story_usage',input,cached,output,estimated_usd:usd};
}
export function parseCompletion(result,body){
 const story=body.response_format.json_schema.name==='portugues_story';
 if(story){
  const metrics=usageMetrics(body.model,result?.usage);
  if(metrics)console.log(JSON.stringify(metrics));
 }
 const choice=result?.choices?.[0],content=choice?.message?.content;
 if(choice?.message?.refusal||typeof content!=='string'||!['stop','length'].includes(choice?.finish_reason))fail('Keine verwendbare KI-Antwort erhalten.',422);
 if(!story&&choice.finish_reason!=='stop')fail('Die KI-Antwort war nicht vollständig.',422);
 try{return JSON.parse(content);}catch{
  // A token limit can truncate the glossary after a complete story. Only accept
  // the two fully quoted fields at the start, never an incomplete story body.
  if(story&&choice.finish_reason==='length'){
   const prefix=content.match(/^\s*\{\s*"title"\s*:\s*"(?:[^"\\]|\\.)*"\s*,\s*"text"\s*:\s*"(?:[^"\\]|\\.)*"\s*(?=,|$)/);
   if(prefix){try{return JSON.parse(prefix[0]+'}');}catch{}}
  }
  fail('Keine gültige KI-Antwort erhalten.',422);
 }
}

async function ask(key,body){
 let response;
 try{
  response=await fetch('https://api.openai.com/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify(body),signal:AbortSignal.timeout(95000)});
 }catch{fail('Die KI antwortet gerade nicht. Keine automatische Neuanfrage.',504);}
 if(response.status===429)fail('KI-Limit erreicht. Bitte später versuchen oder API-Guthaben prüfen.',429);
 if(!response.ok)fail('Die KI ist nicht verfügbar. Bitte API-Zugang und Modell prüfen.',503);
 return parseCompletion(await response.json(),body);
}
function checkChange(kind,item){
 if(!uuid(item?.id))fail('Ungültiger Eintrag.');
 const {id}=item;
 if(kind==='delete'||kind==='forget')return {id};
 if(kind==='remember'&&short(item.lemma,90)&&short(item.german,160)&&(!item.sentence||short(item.sentence,800)))return {id,lemma:lemmaKey(item.lemma),german:item.german.trim(),sentence:item.sentence||''};
 if(kind==='save'&&short(item.title,110)&&short(item.text,9000)&&Array.isArray(item.words)&&item.words.length<=820&&item.words.every(w=>short(w?.form,85)&&short(w.lemma,250)&&(w.german===''||short(w.german,450)))&&Number.isFinite(Date.parse(item.created_at))){
  const expressions=Array.isArray(item.expressions)?item.expressions.slice(0,4).filter(e=>short(e?.form,85)&&short(e.lemma,85)&&short(e.german,155)).map(({form,lemma,german})=>({form,lemma,german})):[];
  const meta=Object.hasOwn(LEVELS,item.difficulty)?{difficulty:item.difficulty,...(Number.isInteger(item.newPercent)&&item.newPercent>=0&&item.newPercent<=100?{newPercent:item.newPercent}:{})}:{};
  return {id,...meta,title:item.title,text:item.text,expressions,words:item.words.map(({form,german,lemma})=>({form,german,lemma})),created_at:item.created_at,topic:String(item.topic||'').slice(0,45),count:Number(item.count)||0};
 }
 fail('Unvollständiger Eintrag.');
}
export async function dispatch(p,ticket,env,serverKey,io={db,rows,ask}){
 const code=env('STORY_DEVICE_CODE')?.trim(),key=env('OPENAI_API_KEY')?.trim();
 const configured=!!code&&code.length>=16,ai=!!key,op=p?.op;
 const secret=await sign(serverKey,'reader-v1:'+code);
 const [expires,mac]=String(ticket||'').split('.');
 const paired=configured&&Number(expires)>Date.now()&&same(mac,await sign(secret,'device:'+expires));
 if(op==='status')return json({configured,ai,paired});
 if(!configured)fail('Die Gerätefreigabe ist noch nicht eingerichtet.',503);
 const limit=(key,n)=>{const v=Number(env('STORY_'+key+'_LIMIT')??n);return Number.isInteger(v)&&v>=0?Math.min(v,1000):n;};
 const reserve=async(kind,id)=>{
  const pair=kind==='pair';
  if(!uuid(id))fail('Ungültige Anfrage.');
  const values=pair?[5,50,500]:[limit('MINUTE',3),limit('DAILY',12),limit('MONTHLY',100)];
  if(values.includes(0)||!await io.db('rpc/trainer_reserve',{p_id:id,p_kind:kind,p_minute:values[0],p_day:values[1],p_month:values[2]}))fail(pair?'Zu viele Versuche. Bitte später erneut probieren.':'Limit erreicht oder Anfrage schon verarbeitet. Es wurde kein weiterer KI-Aufruf gestartet.',429);
 };
 if(op==='pair'){
  await reserve('pair',crypto.randomUUID());
  if(!short(p.code,512)||!same(await sign(serverKey,'reader-v1:'+p.code.trim()),secret))fail('Der Gerätecode stimmt nicht.',403);
  const exp=Date.now()+31536000000,r=json({configured,ai,paired:true});
  r.headers.set('X-Story-Device',exp+'.'+await sign(secret,'device:'+exp));return r;
 }
 if(!paired)fail('Bitte dieses Gerät einmal freigeben.',401);
 const words=async()=>(await io.rows('trainer_wordlist','created_at',true)).map(({id,lemma,german,sentence,created_at})=>({id,lemma,german,sentence,created_at}));
 const context=async()=>createContext(...await Promise.all([io.rows('flashcards','id'),io.rows('user_flashcard_progress','flashcard_id',true)]));
 if(op==='library'){
  const [saved,list]=await Promise.all([io.rows('trainer_stories','created_at',true),words()]);
  return json({stories:saved.map(s=>s.document).reverse(),words:list.reverse()});
 }
 if(!uuid(p.id))fail('Anfrage ohne Kennung.');
 if(op==='change'){
  const item=checkChange(p.kind,p.item);
  if(p.kind==='remember'&&wordExists(item.lemma,(await context()).index))return json({already:true});
  return json(await io.db('rpc/trainer_change',{p_id:p.id,p_kind:p.kind,p_item:item}));
 }
 if(op==='confirm'){
  if(!Array.isArray(p.cards)||!p.cards.length||p.cards.length>60||new Set(p.cards.map(c=>c.id)).size!==p.cards.length)fail('Bitte 1 bis 60 Karten auswählen.');
  const cards=await Promise.all(p.cards.map(c=>verified(secret,c)));
  // Recheck morphology against the current inventory. SQL rechecks IDs and keys under a lock.
  const ctx=await context();
  const liveWords=new Map((await words()).map(w=>[w.id,w]));
  const valid=cards.filter(c=>!liveWords.has(c.id)||!wordExists(liveWords.get(c.id).lemma,ctx.index));
  const duplicates=cards.filter(c=>!valid.includes(c)).map(c=>c.id);
  if(!valid.length)return json({skipped:duplicates,added:[]});
  const res=await io.db('rpc/trainer_confirm',{p_id:p.id,p_cards:valid});
  return json({...res,skipped:[...new Set([...res.skipped,...duplicates])]});
 }
 if(!['story','cards','example'].includes(op))fail('Unbekannte Aktion.');
 if(!ai)fail('Der KI-Zugang ist noch nicht eingerichtet.',503);
 const ctx=await context();
 let params={length:p.length,topic:p.topic,difficulty:p.difficulty??'easy'};
 if(op==='cards')params={items:prepareItems(p.ids,await words(),ctx,Number.isSafeInteger(p.offset)?p.offset:0)};
 if(op==='example'){
  const c=await verified(secret,p.card);
  if(!Number.isInteger(p.index)||!c.examples[p.index])fail('Bitte ein Beispiel wählen.');
  params={item:{portuguese:c.portuguese,german:c.german,example:c.examples[p.index]}};
 }
 const body=aiRequest(op,params,ctx,env('STORY_MODEL')||'gpt-5.4-mini');
 await reserve(op,p.id);
 const raw=await io.ask(key,body);
 if(op==='story')return json(validateStory(raw,ctx,params));
 if(op==='example')return json(checkExample(raw,params.item.example.tense));
 const cards=checkPreview(raw,params.items);
 return json({cards:await Promise.all(cards.map(async c=>({...c,proof:await receipt(secret,c)})))});
}
export async function handler(req){
 try{
  if(req.method!=='POST'||!await authorized(req))return json({message:'Kein Zugriff.'},403);
  const text=await req.text();
  if(text.length>270000)return json({message:'Auswahl zu groß.'},413);
  const {action,payload}=JSON.parse(text);
  if(action!=='stories')return json({message:'Unbekannte Anfrage.'},400);
  return await dispatch(payload,req.headers.get('X-Story-Device'),k=>Deno.env.get(k),req.headers.get('X-Trainer-Key'));
 }catch(error){
  if(error.safe)return json({message:error.message},error.status);
  return json({message:'Abgleich nicht möglich. Gespeicherte Daten bleiben erhalten.'},502);
 }
}
if(import.meta.main)Deno.serve(handler);
