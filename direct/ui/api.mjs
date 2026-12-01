import { createClient } from '@supabase/supabase-js';

const publicUrl = import.meta.env.VITE_DIRECT_SUPABASE_URL;
const publicKey = import.meta.env.VITE_DIRECT_SUPABASE_PUBLISHABLE_KEY;
const webhook = import.meta.env.VITE_DIRECT_N8N_WEBHOOK;
export const existingAccess = import.meta.env.PROD && location.hostname.startsWith('lumostudy-n8n') && location.hostname.endsWith('.vercel.app');
export const configured = existingAccess || Boolean(publicUrl && publicKey && webhook);
export const db = existingAccess
  ? createClient(location.origin + '/api/direct-gateway', 'private-link', { accessToken: async () => 'private-link' })
  : configured ? createClient(publicUrl, publicKey) : null;

export async function readExistingSession() {
  const response = await fetch('/api/web-session', {cache:'no-store'});
  if (!response.ok) return null;
  return (await response.json()).authenticated ? {user:{id:'private-owner'}} : null;
}

async function checked(result) {
  const { data, error } = await result;
  if (error) throw new Error(error.message);
  return data;
}

export async function readMap() {
  const [courses, units, lessons, versions, progress] = await Promise.all([
    checked(db.from('courses').select('id,title').order('created_at')),
    checked(db.from('units').select('id,course_id,title,order_index').order('order_index').order('id')),
    checked(db.from('lessons').select('id,unit_id,title,order_index,active_content_id,pending_content_id').order('order_index').order('id')),
    checked(db.from('lesson_content').select('id,status')),
    checked(db.from('user_progress').select('lesson_id,content_id,sma_passed')),
  ]);
  return {
    courses, units, lessons,
    statuses: Object.fromEntries(versions.map(item => [item.id, item.status])),
    passed: Object.fromEntries(progress.filter(item => item.sma_passed).map(item => [item.lesson_id, item.content_id])),
  };
}

export function createRow(table, values) {
  return checked(db.from(table).insert(values).select('id,title').single());
}

export function renameRow(table, id, title) {
  return checked(db.from(table).update({ title }).eq('id', id));
}

export function deleteRow(table, id) {
  return checked(db.from(table).delete().eq('id', id));
}

export function readLesson(id) {
  return checked(db.rpc('direct_lesson_view', { p_lesson: id }));
}

export function readSource(id) {
  return checked(db.from('lesson_content').select('source_text').eq('id', id).single());
}

export function answer(lesson, kind, item, choice, eventId) {
  return checked(db.rpc('direct_record_answer', {
    p_lesson: lesson.id, p_content: lesson.content_id, p_kind: kind,
    p_item: item.id, p_answer: choice, p_event: eventId,
  }));
}

export async function upload(lessonId, file) {
  let target = webhook;
  let headers;
  if (existingAccess) {
    const ticket = await fetch('/api/direct-gateway/upload-ticket', {cache:'no-store'});
    if (!ticket.ok) throw new Error('No se pudo autorizar la subida del TXT.');
    ({url:target, headers} = await ticket.json());
  } else {
    const { data, error } = await db.auth.getSession();
    if (error || !data.session) throw new Error('Inicia sesión para subir el TXT.');
    headers = {Authorization:'Bearer ' + data.session.access_token};
  }
  const form = new FormData();
  form.append('lesson_id', lessonId);
  form.append('file', file);
  const response = await fetch(target, {
    body: form, method: 'POST',
    headers,
    signal: AbortSignal.timeout(45000),
  });
  const result = await response.json();
  if (!response.ok || !result.job_id) throw new Error(result.error ?? 'El envío no quedó confirmado.');
  return result;
}
