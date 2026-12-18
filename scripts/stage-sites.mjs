// Run only from a tested, public GitHub checkout, into a clean private Sites checkout.
// Tree JSON: GET .../git/trees/<commit>?recursive=1. Never copy in the reverse direction.
import {readFileSync as read,writeFileSync,mkdirSync,existsSync,lstatSync,realpathSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {dirname,join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const root=realpathSync(fileURLToPath(new URL('../',import.meta.url)));
const [, ,destination,manifest,commit]=process.argv;
const target=realpathSync(destination);
assert.notEqual(root,target);
assert.match(commit,/^[a-f0-9]{40}$/);
const tree=JSON.parse(read(manifest,'utf8'));
assert.equal(tree.sha,commit);
assert.equal(tree.truncated,false);
const git=(...args)=>execFileSync('git',args,{cwd:target,encoding:'utf8'}).trim();
assert.equal(git('status','--porcelain'),'','Use a clean private checkout');
const local=file=>read(join(target,file),'utf8');
const extract=(file,re)=>{const v=local(file).match(re)?.[1];assert(v,'Missing deployment setting in '+file);return v;};
const conf=[
 ['00000000-0000-4000-8000-000000000000',extract('web/config.js',/id:'([a-f0-9-]{36})'/)],
 ['appgprj_REPLACE_ME',JSON.parse(local('.openai/hosting.json')).project_id],
 ['supabase.example.invalid',extract('worker/index.js',/https:\/\/([a-z0-9]+\.supabase\.co)\//)],
 ['https://trainer.example.invalid',extract('README.md',/Live: (https:\/\/\S+)/)],
 ['learner@example.invalid',extract('db/schema-single-user.sql',/lower\(email\)='([^']+)'/)],
 ['x'.repeat(64),extract('server/trainer-single-user.js',/EXPECTED_TOKEN_DIGEST='([a-f0-9]{64})'/)],
 ['vokabeln.pdf',extract('extract.py',/pdfplumber.open\('([^']+)'\)/)]
];
conf.push(['SUPABASE_PROJECT_REF',conf[2][1].split('.')[0]]);
assert(conf.every(([placeholder,value])=>value&&value!==placeholder),'Private configuration required');
const output=new Map();
for(const item of tree.tree){
 if(item.type==='tree')continue;
 const file=item.path;
 assert(item.type==='blob'&&item.mode==='100644'&&/^[a-z0-9_.\/-]+$/i.test(file));
 assert(!file.split('/').some(part=>['.git','..','.','node_modules','dist','.env',''].includes(part)));
 for(const dir of [target,root]){
  let p=dir;
  for(const part of file.split('/')){
   p=resolve(p,part);
   if(existsSync(p))assert(!lstatSync(p).isSymbolicLink());
  }
 }
 let bytes=read(join(root,file));
 assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),item.sha,'Unverified GitHub file: '+file);
 if(!file.endsWith('.png')&&!['scripts/stage-sites.mjs','SICHERUNG.md','AGENTS.md'].includes(file)){
  let s=bytes.toString('utf8');
  for(const [placeholder,value] of conf)s=s.replaceAll(placeholder,()=>value);
  bytes=Buffer.from(s);
 }
 output.set(file,bytes);
}
for(const f of git('ls-files').split('\n'))assert(output.has(f),'Review missing file first: '+f);
for(const f of ['web/config.js','.openai/hosting.json'])assert(read(join(target,f)).equals(output.get(f)),'Identity change blocked');
if(process.argv.includes('--check'))console.log('Verified '+output.size+' files.');
else{
 for(const [f,bytes] of output){
  const path=join(target,f);
  mkdirSync(dirname(path),{recursive:true});
  if(!existsSync(path)||!read(path).equals(bytes))writeFileSync(path,bytes);
 }
 console.log('Prepared private release from '+commit);
}
