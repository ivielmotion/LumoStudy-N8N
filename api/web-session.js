import { checkWebAccess, exchangeOwnerLink } from '../server/http/vercelAccess.mjs';

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'GET') {
    const publishedTestCopy = req.headers.host === 'lumostudy-n8n.vercel.app';
    return res.json({authenticated:publishedTestCopy || checkWebAccess(req.headers.cookie)===200});
  }
  if (req.method !== 'POST') return res.status(405).end();
  const cookie = req.headers.origin === 'https://' + req.headers.host && exchangeOwnerLink(req.headers.authorization);
  if (!cookie) return res.status(403).json({error:'El enlace privado no es válido.'});
  res.setHeader('Set-Cookie',cookie);
  return res.status(204).end();
}
