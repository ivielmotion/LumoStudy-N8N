import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { timingSafeEqual } from 'node:crypto';
import { readBody, signatureFor } from './signature.mjs';

const [anon, ...keys] = (await readFile('/run/lumo/supabase.internal','utf8')).trim().split('\n').filter(Boolean);
const pilot = JSON.parse(await readFile('/run/lumo/pilot.json','utf8'));
const storage = 'http://lumostudy-supabase-cmtou1-api-gw-1:8000';
const webhook = 'http://automatizaciones-n8nwithpostgres-wboy7d-n8n-1:5678/webhook/lumostudy-direct-v1';
const appOrigin = 'https://lumostudy-n8n.vercel.app';
const nativeRuntime = 'http://lumostudy-native-api:3100';
if (!anon || !keys.length || !pilot.password) throw new Error('Falta la configuración privada del VPS.');

const resources = new Map([
  ['courses',['GET','POST','PATCH','DELETE']],
  ['units',['GET','POST','PATCH','DELETE']],
  ['lessons',['GET','POST','PATCH','DELETE']],
  ['lesson_content',['GET']],
  ['user_progress',['GET']],
  ['rpc/direct_lesson_view',['POST']],
  ['rpc/direct_record_answer',['POST']],
]);
const recent = new Map();
let session, login;

async function accessToken() {
  if (session?.expires > Date.now()+60000) return session.token;
  login ??= (async () => {
    const response=await fetch(storage+'/auth/v1/token?grant_type=password',{
      method:'POST',headers:{apikey:anon,'content-type':'application/json'},
      body:JSON.stringify({email:'n8n-piloto@lumostudy.test',password:pilot.password}),
    });
    if (!response.ok) throw new Error('Supabase auth no respondió.');
    const result=await response.json();
    session={token:result.access_token,expires:Date.now()+Number(result.expires_in)*1000};
    return session.token;
  })().finally(() => {login=undefined;});
  return login;
}

function authorized(request, body) {
  const timestamp=request.headers['x-lumo-time'];
  const nonce=request.headers['x-lumo-nonce'];
  const signature=request.headers['x-lumo-signature'];
  if (!/^\d{10}$/.test(timestamp??'') || !/^[0-9a-f-]{36}$/.test(nonce??'') || !/^[0-9a-f]{64}$/.test(signature??'')) return false;
  const now=Math.floor(Date.now()/1000);
  if (Math.abs(now-Number(timestamp)) > 45 || recent.has(nonce)) return false;
  if (!keys.some(key=>timingSafeEqual(Buffer.from(signature,'hex'),Buffer.from(
    signatureFor(key,timestamp,nonce,request.method,request.url,body),'hex')))) return false;
  for(const [id, expires] of recent) if(expires<now) recent.delete(id);
  recent.set(nonce,now+100);
  return true;
}

async function serve(request,response) {
  const json=(status,error) => {response.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify({error}));};
  const url=new URL(request.url,'http://localhost');
  const path=url.pathname.slice('/lumo-direct/'.length);
  const browserUpload=url.pathname==='/lumo-direct/upload' && request.headers.origin===appOrigin;
  if (browserUpload) {
    response.setHeader('Access-Control-Allow-Origin',appOrigin);
    response.setHeader('Vary','Origin');
    if (request.method==='OPTIONS') {
      return response.writeHead(204,{
        'Access-Control-Allow-Methods':'POST',
        'Access-Control-Allow-Headers':'content-type,x-lumo-time,x-lumo-nonce,x-lumo-signature',
      }).end();
    }
  }
  const resource=path.startsWith('rest/v1/')?path.slice('rest/v1/'.length):'';
  const upload=path==='upload' && request.method==='POST';
  const health=path==='health' && request.method==='GET';
  const native = /^native\/api\/[\w/-]+$/.test(path);
  if (!url.pathname.startsWith('/lumo-direct/') || (!native && !health && !upload && !resources.get(resource)?.includes(request.method))) return json(404,'Ruta no disponible.');
  if (browserUpload && !authorized(request,Buffer.alloc(0))) return json(403,'La autorización de subida caducó.');
  const body=['GET','HEAD'].includes(request.method)?Buffer.alloc(0):await readBody(request,native?4_000_000:600_000);
  if (!browserUpload && !authorized(request,body)) return json(403,'Acceso al VPS no autorizado.');
  if (health) {
    await accessToken();
    return response.writeHead(204).end();
  }
  const headers=native?{}:{Authorization:'Bearer '+await accessToken(),apikey:anon,'accept-profile':'lumo_direct','content-profile':'lumo_direct'};
  for(const name of ['content-type','accept','prefer','range','range-unit']) {
    const value=request.headers[name];
    if (typeof value==='string') headers[name]=value;
  }
  const target=native?nativeRuntime+path.slice('native'.length)+url.search:upload?webhook:storage+'/'+path+url.search;
  const upstream=await fetch(target,{method:request.method,headers,...(body.length?{body}:{}),signal:AbortSignal.timeout(native?48000:41000)});
  const output={};
  for(const name of ['content-type','content-range','content-location']) {
    const value=upstream.headers.get(name);
    if (value) output[name]=value;
  }
  response.writeHead(upstream.status,output).end(Buffer.from(await upstream.arrayBuffer()));
}

createServer((req,res)=>{serve(req,res).catch(error=>{
  if (res.headersSent) {res.end();return;}
  res.writeHead(error instanceof RangeError?413:502,{'content-type':'application/json'})
    .end(JSON.stringify({error:'No respondió el servicio de LumoStudy.'}));
});}).listen(8080,'0.0.0.0',()=>console.log('Conexión privada de LumoStudy disponible.'));
