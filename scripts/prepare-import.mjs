import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
export const normalize=value=>String(value).normalize('NFC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('und').replaceAll('ß','ss');
const loose=value=>normalize(value).normalize('NFD').replace(/\p{M}/gu,'').replace(/[\p{P}\p{S}\s]/gu,'');
const identity=c=>normalize(c.german)+'\u0000'+normalize(c.portuguese);
function validate(c){for(const k of ['german','portuguese','category','example_de','example_pt'])if(typeof c[k]!=='string'||!c[k].trim())throw Error(`Missing ${k}`);if(c.verb_infinitives&&!Array.isArray(c.verb_infinitives))throw Error('verb_infinitives must be an array');}
export function planImport(existing,candidates){
  const known=[...existing],exact=new Map(existing.map(c=>[identity(c),c]));
  const result={new_cards:[],duplicates:[],possible_duplicates:[]};
  for(const candidate of candidates){
    validate(candidate);const c={...candidate};delete c.id;
    const key=identity(c);
    if(exact.has(key)){result.duplicates.push({candidate:c,existing_id:exact.get(key).id??null,reason:'Same accent-preserving normalized German/Portuguese pair'});continue;}
    const verbSet=new Set((c.verb_infinitives||[]).map(normalize));
    const matches=known.filter(x=>(loose(x.portuguese)===loose(c.portuguese))||(loose(x.german)===loose(c.german))||(x.verb_infinitives||[]).some(v=>verbSet.has(normalize(v))));
    if(matches.length){result.possible_duplicates.push({candidate:c,existing_ids:matches.map(x=>x.id??null),reason:'Similar spelling, accent difference, translation, or verb infinitive: manual review required'});continue;}
    result.new_cards.push(c);known.push(c);exact.set(key,c);
  }
  return result;
}
const quote=value=>"'"+String(value).replaceAll("'","''")+"'";
export function insertSQL(cards){
  if(!cards.length)return '-- No unambiguous new cards. No writes.\n';
  const fields=['german','portuguese','category','example_de','example_pt','note','verb_infinitives'];
  const values=cards.map(c=>'('+fields.map(k=>k==='verb_infinitives'?'ARRAY['+(c[k]||[]).map(quote).join(',')+']::text[]':quote(c[k]||'')).join(',')+')');
  return 'BEGIN;\nINSERT INTO public.flashcards ('+fields.join(',')+') VALUES\n'+values.join(',\n')+'\nON CONFLICT (german_normalized,portuguese_normalized) DO NOTHING\nRETURNING id,german,portuguese;\nCOMMIT;\n';
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [existingPath,candidatesPath,outputPrefix]=process.argv.slice(2);
  if(!outputPrefix)throw Error('Usage: node scripts/prepare-import.mjs current-cards.json candidates.json /absolute/output-prefix');
  const report=planImport(JSON.parse(await readFile(existingPath)),JSON.parse(await readFile(candidatesPath)));
  await writeFile(outputPrefix+'.review.json',JSON.stringify(report,null,2));
  await writeFile(outputPrefix+'.sql',insertSQL(report.new_cards));
  console.log(JSON.stringify({new:report.new_cards.length,exact_duplicates:report.duplicates.length,needs_review:report.possible_duplicates.length}));
}
