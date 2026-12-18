import {candidates,targetedUpdates,sourceDuplicates,existingExampleVerbs} from '../data/grammar-update.mjs';
import {normalize} from './prepare-import.mjs';
const key=c=>normalize(c.german)+'\u0000'+normalize(c.portuguese);
const sentenceKey=c=>normalize(c.portuguese).replace(/\(eu\)\s*|^eu\s+/g,'').replace(/[.!?]/g,'').trim();
export function grammarPlan(existing){
 const pairs=new Set(existing.map(key)),sentences=new Map(existing.map(c=>[sentenceKey(c),c]));
 const inserted=[],duplicates=[];
 for(const c of candidates){
  const match=sentences.get(sentenceKey(c));
  if(pairs.has(key(c))||(match&&c.learning_content.kind!=='overview')){duplicates.push({german:c.german,existing_id:match?.id});continue;}
  inserted.push(c);pairs.add(key(c));sentences.set(sentenceKey(c),c);
 }
 for(const u of targetedUpdates){const old=existing.find(c=>c.id===u.id);if(!old||old.portuguese!==u.expected_portuguese)throw Error('Existing card identity changed: '+u.id);}
 const updates=structuredClone(targetedUpdates);
 for(const old of existing){const verbs=existingExampleVerbs[old.id];if(verbs&&JSON.stringify(verbs)!==JSON.stringify(old.verb_infinitives)){
  const existingUpdate=updates.find(u=>u.id===old.id);
  if(existingUpdate)existingUpdate.patch.verb_infinitives=verbs;
  else updates.push({id:old.id,expected_portuguese:old.portuguese,patch:{verb_infinitives:verbs}});
 }}
 return {inserted,duplicates,updates,sourceDuplicates};
}
export function grammarSQL(plan){
 const q=s=>"'"+String(s).replaceAll("'","''")+"'";
 const value=v=>Array.isArray(v)?'ARRAY['+v.map(q).join(',')+']::text[]':q(v);
 const updates=plan.updates.map(u=>'UPDATE public.flashcards SET '+Object.entries(u.patch).map(([k,v])=>k+'='+value(v)).join(',')+' WHERE id='+u.id+' AND portuguese='+q(u.expected_portuguese)+';').join('\n');
 const fields=['german','portuguese','category','example_de','example_pt','note','source_note','verb_infinitives','conjugation','learning_content'];
 return `BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
-- Short import guard: block concurrent progress writes only during this transaction.
LOCK TABLE public.user_flashcard_progress IN SHARE MODE;
SELECT set_config('trainer.import_before',(SELECT md5(jsonb_agg(to_jsonb(p) ORDER BY user_id,flashcard_id)::text) FROM public.user_flashcard_progress p),true);
${updates}
INSERT INTO public.flashcards (${fields.join(',')})
SELECT ${fields.join(',')} FROM jsonb_populate_recordset(null::public.flashcards,${q(JSON.stringify(plan.inserted))}::jsonb)
ON CONFLICT(german_normalized,portuguese_normalized) DO NOTHING;
DO $$ BEGIN
 ASSERT (SELECT md5(jsonb_agg(to_jsonb(p) ORDER BY user_id,flashcard_id)::text) FROM public.user_flashcard_progress p)=current_setting('trainer.import_before'),'Progress changed: entire content import aborted';
END $$;
COMMIT;`;
}
