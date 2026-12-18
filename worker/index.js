// Public single-user trainer. The new private area additionally requires a paired device.
const DEVICE='__Host-trainer-reader';
const ENDPOINT='https://supabase.example.invalid/functions/v1/trainer-single-user';
const actions=new Set(['profile','learning','seen','review','import','sync','stories']);
export default {
  async fetch(request,env){
    const url=new URL(request.url),path=url.pathname;
    if(path.startsWith('/api/')){
      const action=path.slice(5),read=action==='profile'||action==='learning';
      if(!actions.has(action))return Response.json({message:'Unbekannte Funktion.'},{status:404});
      if(request.method!==(read?'GET':'POST'))return new Response(null,{status:405});
      const origin=request.headers.get('origin');
      if((origin&&origin!==url.origin)||request.headers.get('sec-fetch-site')==='cross-site')return new Response(null,{status:403});
      if(!env.TRAINER_BACKEND_TOKEN)return Response.json({message:'Serververbindung nicht eingerichtet.'},{status:503});
      try{
        const body=read?'{}':await request.text();
        if(body.length>262144)return new Response(null,{status:413});
        const payload=JSON.parse(body);
        const stories=action==='stories';
        const headers={'Content-Type':'application/json','X-Trainer-Key':env.TRAINER_BACKEND_TOKEN};
        if(stories){
          if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))return new Response(null,{status:415});
          const cookie=(request.headers.get('cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(DEVICE+'='));
          if(cookie)headers['X-Story-Device']=cookie.slice(DEVICE.length+1);
        }
        const result=await fetch(stories?ENDPOINT.replace('trainer-single-user','trainer-stories'):ENDPOINT,{method:'POST',headers,body:JSON.stringify({action,payload}),signal:AbortSignal.timeout(stories?110000:20000)});
        const out={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
        if(stories&&payload.op==='pair'&&result.ok){
          const ticket=result.headers.get('X-Story-Device');
          if(ticket&&/^\d+\.[a-f0-9]{64}$/.test(ticket))out['Set-Cookie']=DEVICE+'='+ticket+'; Max-Age=31536000; Path=/; Secure; HttpOnly; SameSite=Strict';
        }
        return new Response(await result.text(),{status:result.status,headers:out});
      }catch{return Response.json({message:'Supabase ist gerade nicht erreichbar. Bitte erneut versuchen.'},{status:502,headers:{'Cache-Control':'no-store'}});}
    }
    if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405});
    const asset=ASSETS[path==='/'?'/index.html':path];
    if(!asset)return new Response('Nicht gefunden',{status:404});
    const body=asset.base64?Uint8Array.from(atob(asset.body),c=>c.charCodeAt(0)):asset.body;
    return new Response(request.method==='HEAD'?null:body,{headers:{'Content-Type':asset.type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...(path==='/sw.js'?{'Service-Worker-Allowed':'/'}:{})}});
  }
};
