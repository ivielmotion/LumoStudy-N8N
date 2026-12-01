import { randomUUID } from 'node:crypto';
import { readBody, signatureFor } from '../direct/vps/signature.mjs';

const productionHost = 'lumostudy-n8n.vercel.app';
const relay = 'https://lumostudy-supabase.77.216.163.67.sslip.io';

export default async function handler(req, res) {
  res.setHeader('Cache-Control','private, no-store');
  if (req.headers.host !== productionHost) return res.status(403).end();
  if (req.headers.origin && req.headers.origin !== 'https://' + productionHost) return res.status(403).end();
  if (!['GET','HEAD','POST','PATCH','PUT','DELETE'].includes(req.method)) return res.status(405).end();

  const url = new URL(req.url,'http://localhost');
  const path = url.searchParams.get('nativePath') ?? url.pathname.slice('/api/'.length);
  url.searchParams.delete('nativePath');
  if (!/^[\w/-]+$/.test(path) || path === 'native-gateway') return res.status(404).end();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return res.status(503).json({error:'La conexión de LumoStudy aún no está configurada.'});

  const target = '/lumo-direct/native/api/' + path + url.search;
  try {
    const body = ['GET','HEAD'].includes(req.method) ? Buffer.alloc(0) : await readBody(req,4_000_000);
    const time = String(Math.floor(Date.now()/1000));
    const nonce = randomUUID();
    const headers = {
      'x-lumo-time':time, 'x-lumo-nonce':nonce,
      'x-lumo-signature':signatureFor(key,time,nonce,req.method,target,body),
    };
    if (req.headers['content-type']) headers['content-type']=req.headers['content-type'];
    const response = await fetch(relay+target,{method:req.method,headers,
      ...(body.length?{body}:{}),signal:AbortSignal.timeout(50000)});
    const type = response.headers.get('content-type');
    if (type) res.setHeader('Content-Type',type);
    return res.status(response.status).end(req.method==='HEAD'?undefined:Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    return res.status(error instanceof RangeError?413:502).json({
      error:error instanceof RangeError?error.message:'El motor de LumoStudy no respondió.',
    });
  }
}
