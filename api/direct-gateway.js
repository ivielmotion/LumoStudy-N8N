import { randomUUID } from 'node:crypto';
import { checkWebAccess } from '../server/http/vercelAccess.mjs';
import { readBody, signatureFor } from '../direct/vps/signature.mjs';

const root = 'https://lumostudy-supabase.77.216.163.67.sslip.io/lumo-direct';
const publicDemoHost = 'lumostudy-n8n.vercel.app';

export default async function handler(req, res) {
  res.setHeader('Cache-Control','private, no-store');
  if (!['GET','POST','PATCH','DELETE','HEAD'].includes(req.method)) return res.status(405).end();
  const url = new URL(req.url,'http://localhost');
  const path = url.searchParams.get('directPath') ?? url.pathname.slice('/api/direct-gateway/'.length);
  if (req.method === 'GET' && path === 'connection') {
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const ok = key && await forward(req,'/lumo-direct/health',Buffer.alloc(0),key).then(r=>r.ok).catch(()=>false);
    return res.status(ok?200:503).json({connected:Boolean(ok)});
  }
  if (req.headers.host !== publicDemoHost && checkWebAccess(req.headers.cookie)!==200) {
    return res.status(403).json({error:'Abre la copia publicada de LumoStudy.'});
  }
  if (req.headers.origin && req.headers.origin !== 'https://' + req.headers.host) return res.status(403).end();
  const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return res.status(503).json({error:'La conexión de LumoStudy aún no está configurada.'});
  if (req.method === 'GET' && path === 'upload-ticket') {
    const target = '/lumo-direct/upload';
    return res.json({
      url: root + '/upload',
      headers: signedHeaders(key,'POST',target,Buffer.alloc(0)),
    });
  }
  if (path === 'upload') return res.status(404).end();

  url.searchParams.delete('directPath');
  const target = '/lumo-direct/' + path + url.search;
  try {
    const body = ['GET','HEAD'].includes(req.method) ? Buffer.alloc(0) : await readBody(req);
    const result = await forward(req,target,body,key);
    for (const name of ['content-type','content-range','content-location']) {
      const value=result.headers.get(name);
      if(value) res.setHeader(name,value);
    }
    res.status(result.status).end(req.method==='HEAD'? undefined : Buffer.from(await result.arrayBuffer()));
  } catch (error) {
    const oversized=error instanceof RangeError;
    res.status(oversized?413:502).json({error:oversized?error.message:'No respondió el servicio del VPS.'});
  }
}

function signedHeaders(key, method, target, body) {
  const now = String(Math.floor(Date.now()/1000));
  const nonce = randomUUID();
  return {'x-lumo-time':now,'x-lumo-nonce':nonce,'x-lumo-signature':signatureFor(key,now,nonce,method,target,body)};
}

function forward(req,target,body,key) {
  const headers = signedHeaders(key,req.method,target,body);
  for(const name of ['content-type','accept','prefer','range','range-unit']) {
    const value=req.headers[name];
    if(typeof value==='string') headers[name]=value;
  }
  return fetch(root+target.slice('/lumo-direct'.length),{method:req.method,headers,
    ...(body.length?{body}:{}),signal:AbortSignal.timeout(45000)});
}
