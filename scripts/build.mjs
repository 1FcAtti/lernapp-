import {readFile,writeFile,mkdir,readdir,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const root=new URL('../',import.meta.url),assets={};
const types={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',svg:'image/svg+xml',png:'image/png',webmanifest:'application/manifest+json'};
for(const file of await readdir(new URL('web/',root))){
  const type=types[file.split('.').at(-1)];if(!type)throw Error('Unrecognized web asset: '+file);
  assets['/'+file]={body:await readFile(new URL('web/'+file,root),file.endsWith('.png')?'base64':'utf8'),type,...(file.endsWith('.png')?{base64:true}:{})};
}
const hash=createHash('sha256').update(JSON.stringify(assets)).digest('hex').slice(0,16);
const files=['/',...Object.keys(assets).filter(p=>p!=='/sw.js')];
assets['/sw.js'].body=assets['/sw.js'].body.replace('__BUILD_HASH__',hash).replace('__PRECACHE_FILES__',JSON.stringify(files));
await rm(new URL('dist/',root),{recursive:true,force:true});
await mkdir(new URL('dist/server/',root),{recursive:true});
await mkdir(new URL('dist/.openai/',root),{recursive:true});
const worker=await readFile(new URL('worker/index.js',root),'utf8');
await writeFile(new URL('dist/server/index.js',root),'const ASSETS='+JSON.stringify(assets)+';\n'+worker);
await writeFile(new URL('dist/.openai/hosting.json',root),await readFile(new URL('.openai/hosting.json',root)));
const built=await import(new URL('dist/server/index.js',root));
if(typeof built.default?.fetch!=='function')throw Error('Invalid Worker export');
console.log('Built and validated private Sites Worker with '+Object.keys(assets).length+' embedded assets.');
