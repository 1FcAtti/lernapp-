// Managed Sites QA only. In-memory seed cards; never forwards a review or uses a production secret.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {SINGLE_USER} from '../web/config.js';
import worker from '../dist/server/index.js';
const cards=JSON.parse(await readFile(new URL('../data/cards.json',import.meta.url)));
const profile=SINGLE_USER;
const learning={cards,progress:[],events:[],imports:[]};
const reply=data=>Response.json(data,{headers:{'Cache-Control':'no-store'}});
const opt=(key,def)=>process.argv.includes(key)?process.argv[process.argv.indexOf(key)+1]:def;
createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost');
 let response;
 if(url.pathname==='/api/profile')response=reply(profile);
 else if(url.pathname==='/api/learning')response=reply(learning);
 else if(url.pathname==='/api/stories')response=reply({configured:false,paired:false,ai:false});
 else response=await worker.fetch(new Request(url,{method:req.method}),{});
 res.writeHead(response.status,Object.fromEntries(response.headers));
 res.end(new Uint8Array(await response.arrayBuffer()));
}).listen(Number(opt('--port',process.env.PORT||5173)),opt('--host','127.0.0.1'));
