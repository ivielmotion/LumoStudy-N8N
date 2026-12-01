import { createHash, createHmac } from 'node:crypto';

export function signatureFor(key, timestamp, nonce, method, target, body) {
  return createHmac('sha256', key).update([
    'lumostudy-direct-vps-v1', timestamp, nonce, method, target,
    createHash('sha256').update(body).digest('hex'),
  ].join('\n')).digest('hex');
}

export async function readBody(request, max = 600000) {
  const buffers = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > max) throw new RangeError('El archivo supera el tamaño permitido.');
    buffers.push(chunk);
  }
  return Buffer.concat(buffers);
}
