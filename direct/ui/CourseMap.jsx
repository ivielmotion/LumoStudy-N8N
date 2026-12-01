import { useState } from 'react';
import { createRow, deleteRow, renameRow } from './api.mjs';

function ItemForm({ label, submit, existing = '' }) {
  const [text, setText] = useState(existing);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await submit(text.trim());
      if (!existing) setText('');
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  return <form onSubmit={save} className="inline-form">
    <input aria-label={label} placeholder={label} maxLength={180} required value={text} onChange={event => setText(event.target.value)} />
    <button className="quiet" disabled={busy || !text.trim()}>{existing ? 'Guardar' : 'Añadir'}</button>
    {error && <p role="alert">{error}</p>}
  </form>;
}

function ManageItem({ item, table, refresh }) {
  const [error, setError] = useState('');
  async function remove() {
    if (!window.confirm('¿Eliminar «' + item.title + '» y su contenido?')) return;
    try {
      await deleteRow(table, item.id);
      await refresh();
    } catch (error) {
      setError(error.message);
    }
  }
  return <details className="manage">
    <summary aria-label={'Editar ' + item.title}>Editar</summary>
    <ItemForm label="Nuevo nombre" existing={item.title} submit={async title => { await renameRow(table, item.id, title); await refresh(); }} />
    <button className="quiet delete" onClick={remove}>Eliminar</button>
    {error && <p role="alert">{error}</p>}
  </details>;
}

function lessonStatus(data, lesson) {
  const { active_content_id: active, pending_content_id: pending } = lesson;
  if (pending && data.statuses[pending] === 'processing') return ['Preparando', 'processing'];
  if (pending && data.statuses[pending] === 'failed') return ['Revisar error', 'failed'];
  if (active && data.passed[lesson.id] === active) return ['SMA aprobado', 'complete'];
  return active ? ['Lista', 'ready'] : ['Falta TXT', 'draft'];
}

export function CourseMap({ data, current, choose, refresh }) {
  const [courseId, setCourseId] = useState('');
  const course = data.courses.find(item => item.id === courseId) ?? data.courses[0];
  const units = data.units.filter(unit => unit.course_id === course?.id);
  const add = (table, parent = {}) => async title => {
    const item = await createRow(table, { ...parent, title });
    if (table === 'courses') setCourseId(item.id);
    await refresh();
    if (table === 'lessons') choose(item.id);
  };
  return <section className="panel">
    <header className="panel-head"><div><p className="eyebrow">Biblioteca</p><h2>Mapa del curso</h2></div></header>
    <ItemForm label="Nuevo curso" submit={add('courses')} />
    {!!data.courses.length && <div className="course-picker">
      <label>Curso<select value={course.id} onChange={event => setCourseId(event.target.value)}>
        {data.courses.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select></label>
      <ManageItem key={course.id} item={course} table="courses" refresh={refresh} />
    </div>}
    {units.map(unit => <article className="unit" key={unit.id}>
      <header><h3>{unit.title}</h3><ManageItem item={unit} table="units" refresh={refresh} /></header>
      <ol>{data.lessons.filter(lesson => lesson.unit_id === unit.id).map(lesson => {
        const [label, status] = lessonStatus(data, lesson);
        return <li key={lesson.id}>
          <button className="lesson" aria-pressed={current === lesson.id} onClick={() => choose(lesson.id)}>
            <span>{lesson.title}</span><span className={'badge ' + status}>{label}</span>
          </button>
          <ManageItem item={lesson} table="lessons" refresh={refresh} />
        </li>;
      })}</ol>
      <ItemForm label="Nueva lección" submit={add('lessons', { unit_id: unit.id })} />
    </article>)}
    {course && <ItemForm label="Nueva unidad" submit={add('units', { course_id: course.id })} />}
    {!course && <p>Crea un curso para organizar tus unidades y lecciones.</p>}
  </section>;
}
