import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { configured, db, existingAccess, readExistingSession, readLesson, readMap, readSource, upload } from './api.mjs';
import { CourseMap } from './CourseMap.jsx';
import { Study } from './Study.jsx';
import './styles.css';

const views = [['map', 'Mapa'], ['practice', 'Práctica'], ['exam', 'Examen SMA']];

function SignIn({ error: initialError }) {
  const [message, setMessage] = useState(initialError ?? '');
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setBusy(true);
    setMessage('');
    try {
      const credentials = { email: values.get('email'), password: values.get('password') };
      const signup = event.nativeEvent.submitter?.value === 'signup';
      const result = await (signup ? db.auth.signUp(credentials) : db.auth.signInWithPassword(credentials));
      if (result.error) throw result.error;
      if (signup && !result.data.session) setMessage('Revisa tu correo para confirmar tu cuenta.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }
  return <section className="panel sign-in"><p className="eyebrow">Tus cursos</p><h2>Inicia sesión</h2>
    <form onSubmit={submit}>
      <label>Correo<input type="email" name="email" autoComplete="email" required /></label>
      <label>Contraseña<input type="password" name="password" autoComplete="current-password" minLength={6} required /></label>
      <div className="actions"><button disabled={busy}>Entrar</button><button disabled={busy} className="quiet" value="signup">Crear cuenta</button></div>
    </form>
    {message && <p role="status">{message}</p>}
  </section>;
}

function LessonPanel({ lesson, refresh, onPractice }) {
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const stuck = lesson.pending?.status === 'processing' && Date.now() - Date.parse(lesson.pending.started_at) > 30 * 60 * 1000;
  const retry = lesson.pending?.status === 'failed' || stuck;
  const working = lesson.pending?.status === 'processing' && !stuck;
  async function send(file) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await upload(lesson.id, file);
      setMessage(result.status === 'ready' ? 'El paquete ya está listo.' : 'TXT recibido. Encargo ' + result.job_id.slice(0, 8) + '.');
      await refresh();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  async function retryPending() {
    try {
      const source = await readSource(lesson.pending.id);
      await send(new File([source.source_text], 'reintento.txt', { type: 'text/plain' }));
    } catch (error) {
      setError(error.message);
    }
  }
  return <section className="panel">
    <header className="panel-head"><div><p className="eyebrow">Lección seleccionada</p><h2>{lesson.title}</h2></div></header>
    <form onSubmit={event => { event.preventDefault(); if (file) void send(file); }} className="upload">
      <label>Material de la lección<input type="file" accept=".txt,text/plain" required onChange={event => setFile(event.target.files[0])}/></label>
      <button disabled={busy || !file}>{busy ? 'Enviando…' : 'Subir TXT vía n8n'}</button>
    </form>
    {working && <p role="status">n8n está preparando una versión. Puedes cerrar la página y volver más tarde.</p>}
    {retry && <div role="status" className="state">
      <p>{lesson.pending.error || 'La preparación se detuvo. Puedes reintentar el mismo encargo.'}</p>
      <button className="quiet" disabled={busy} onClick={retryPending}>Reintentar este TXT</button>
    </div>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    {!!lesson.concepts.length && <div className="concepts">
      <header><h3>Conceptos principales</h3><button onClick={onPractice}>Ir a práctica</button></header>
      {lesson.concepts.map(concept => <details key={concept.key}>
        <summary>{concept.title}</summary><p>{concept.definition}</p><p>{concept.example}</p><blockquote>{concept.quote}</blockquote>
      </details>)}
    </div>}
  </section>;
}

function Workspace({ session }) {
  const [data, setData] = useState(null);
  const [lesson, setLesson] = useState(null);
  const [lessonId, setLessonId] = useState(() => sessionStorage.getItem('direct-lesson:' + session.user.id));
  const [view, setView] = useState('map');
  const [error, setError] = useState('');
  const refreshMap = useCallback(async () => {
    const result = await readMap();
    setData(result);
    setLessonId(previous => result.lessons.some(item => item.id === previous) ? previous : null);
  }, []);
  const refreshLesson = useCallback(async () => {
    if (!lessonId) { setLesson(null); return; }
    const current = await readLesson(lessonId);
    setLesson(value => value?.id && value.id !== lessonId ? value : current);
  }, [lessonId]);
  const report = useCallback(error => setError(error.message), []);
  const refresh = useCallback(async () => {
    await Promise.all([refreshMap(), refreshLesson()]);
  }, [refreshMap, refreshLesson]);
  useEffect(() => { refreshMap().catch(report); }, [refreshMap, report]);
  useEffect(() => {
    let live = true;
    if (lessonId) {
      sessionStorage.setItem('direct-lesson:' + session.user.id, lessonId);
      readLesson(lessonId).then(value => { if (live) setLesson(value); }).catch(error => { if (live) report(error); });
    } else {
      sessionStorage.removeItem('direct-lesson:' + session.user.id);
    }
    return () => { live = false; };
  }, [lessonId, report, session.user.id]);
  const current = lesson?.id === lessonId ? lesson : null;
  useEffect(() => {
    if (current?.pending?.status !== 'processing') return;
    const timer = setInterval(() => refresh().catch(report), 3500);
    return () => clearInterval(timer);
  }, [current?.pending?.status, refresh, report]);

  return <>
    <nav className="segmented nav" aria-label="Estudio">
      {views.map(([id, label]) => <button key={id} onClick={() => setView(id)} aria-pressed={view === id}>{label}</button>)}
    </nav>
    {error && <p className="notice" role="alert">{error} <button className="quiet" onClick={() => { setError(''); refresh().catch(report); }}>Actualizar</button></p>}
    {view === 'map' && <div className="workspace">
      {data ? <CourseMap data={data} current={lessonId} choose={id => { setLessonId(id); setError(''); }} refresh={refreshMap} />
        : <section className="panel"><p>Cargando cursos…</p></section>}
      {current ? <LessonPanel key={current.id} lesson={current} refresh={refresh} onPractice={() => setView('practice')} />
        : <section className="panel"><h2>Abre una lección</h2><p>Elige una lección del mapa para cargar su TXT o consultar sus conceptos.</p></section>}
    </div>}
    {view !== 'map' && (current ? <Study key={current.id + ':' + current.content_id + ':' + view} mode={view} lesson={current} refresh={() => refresh().catch(report)} onPractice={() => setView('practice')} />
      : <section className="panel"><h2>Elige una lección</h2><button onClick={() => setView('map')}>Ir al mapa</button></section>)}
  </>;
}

function App() {
  const [session, setSession] = useState(undefined);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!configured) return;
    if (existingAccess) {
      readExistingSession().then(setSession).catch(() => setSession(null));
      return;
    }
    db.auth.getSession().then(({ data, error }) => { setSession(data.session); if (error) setError(error.message); });
    const { data } = db.auth.onAuthStateChange((_, value) => setSession(value));
    return () => data.subscription.unsubscribe();
  }, []);
  return <main className="shell">
    <header className="top"><div><div className="brand">LumoStudy <span>N8N</span></div>
      <p>Del texto a la práctica</p></div>
      {session && !existingAccess && <button className="quiet" onClick={() => db.auth.signOut()}>Cerrar sesión</button>}
    </header>
    {!configured ? <section className="panel"><h2>Conexión pendiente</h2><p>Esta copia necesita la dirección de su base de pruebas y del flujo n8n.</p></section>
      : session === undefined ? <p>Cargando sesión…</p>
      : session ? <Workspace key={session.user.id} session={session} />
      : existingAccess ? <section className="panel"><h2>Acceso privado</h2><p>Abre la app con tu enlace privado de LumoStudy.</p></section>
      : <SignIn error={error} />}
  </main>;
}

createRoot(document.getElementById('root')).render(<App />);
