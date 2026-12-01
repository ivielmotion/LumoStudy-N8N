import { useState } from 'react';
import { answer } from './api.mjs';

function latestAnswers(lesson, kind) {
  const results = Object.values(lesson.progress?.answers ?? {})
    .filter(result => result.content_id === lesson.content_id && result.kind === kind)
    .sort((one, two) => Date.parse(one.at) - Date.parse(two.at));
  return Object.fromEntries(results.map(result => [result.item_id, result]));
}

export function Study({ lesson, mode, refresh, onPractice }) {
  const exam = mode === 'exam';
  const mastery = lesson.progress?.srs_mastery ?? 0;
  const history = latestAnswers(lesson, exam ? 'exam' : 'practice');
  const [index, setIndex] = useState(0);
  const [category, setCategory] = useState('all');
  const [sessionItems, setSessionItems] = useState(null);
  const [revealed, setRevealed] = useState(false);
  const [result, setResult] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [event, setEvent] = useState(null);
  const due = (lesson.practice ?? []).filter(item => !history[item.id] || Date.parse(history[item.id].due_at) <= Date.now());
  const selected = exam ? lesson.exam : category === 'due' ? due : lesson.practice;
  const items = sessionItems ?? selected;
  const item = items[index];

  async function submit(choice) {
    setSaving(true);
    setError('');
    const eventId = event?.choice === choice ? event.id : crypto.randomUUID();
    setEvent({ id: eventId, choice });
    try {
      const saved = await answer(lesson, exam ? 'exam' : 'practice', item, choice, eventId);
      setResult(saved);
      void refresh();
    } catch (error) {
      setError(error.message);
    } finally {
      setSaving(false);
    }
  }

  function advance() {
    setIndex(index + 1);
    setRevealed(false);
    setResult(null);
    setEvent(null);
    setError('');
  }

  function start(filter) {
    setCategory(filter);
    setSessionItems(filter === 'due' ? due : exam ? lesson.exam : lesson.practice);
    setIndex(0);
    setRevealed(false);
    setResult(null);
    setEvent(null);
    setError('');
  }

  if (!lesson.content_id) return <section className="panel"><h2>Material en preparación</h2><p>Cuando esté listo, podrás estudiar esta lección.</p></section>;
  if (exam && mastery < 70 && !sessionItems) return <section className="panel"><h2>SMA bloqueado</h2><p>Completa al menos el 70 % de la práctica. Actualmente tienes {mastery} %.</p><button onClick={onPractice}>Ir a práctica</button></section>;

  return <section className="panel">
    <header className="panel-head">
      <div><p className="eyebrow">{exam ? 'Evaluación' : 'Aprendizaje'}</p><h2>{exam ? 'Examen SMA' : 'Práctica'}</h2></div>
      <span className="badge">{exam ? (lesson.progress?.sma_passed ? 'Aprobado' : 'Disponible') : mastery + ' % de dominio'}</span>
    </header>
    {!exam && <div className="segmented">
      <button type="button" aria-pressed={category === 'all'} onClick={() => start('all')}>Todas las actividades</button>
      <button type="button" aria-pressed={category === 'due'} onClick={() => start('due')}>Repasar hoy ({due.length})</button>
    </div>}
    {item && <div className="activity">
      <p className="eyebrow">{item.kind === 'flashcard' ? 'Tarjeta' : exam ? 'Pregunta SMA' : 'Quiz'} · {index + 1} de {items.length}</p>
      <h3>{item.prompt}</h3>
      {item.kind === 'flashcard' && !revealed && <button onClick={() => { setSessionItems(items); setRevealed(true); }}>Mostrar respuesta</button>}
      {item.kind === 'flashcard' && revealed && <p className="flashcard-answer">{item.answer}</p>}
      {item.kind === 'flashcard' && revealed && !result && <div className="actions">
        <button disabled={saving} onClick={() => submit('recordé')}>Lo recordé</button>
        <button disabled={saving} className="quiet" onClick={() => submit('repasar')}>Necesito repasarlo</button>
      </div>}
      {item.kind !== 'flashcard' && !result && <div className="options">
        {item.options.map(option => <button key={option} disabled={saving} className="quiet" onClick={() => { setSessionItems(items); void submit(option); }}>{option}</button>)}
      </div>}
      {result && <div className="feedback" aria-live="polite">
        <strong>{result.correct ? 'Respuesta correcta' : 'Para repasar'}</strong>
        <p>{result.explanation}</p>
        {result.evidence_quote && <blockquote>{result.evidence_quote}</blockquote>}
        <button onClick={advance}>{index + 1 === items.length ? 'Ver resultado' : 'Siguiente'}</button>
      </div>}
      {error && <p role="alert">{error}</p>}
    </div>}
    {!item && <div className="activity">
      <h3>{!items.length ? 'Ya estás al día' : exam ? (lesson.progress?.sma_passed ? 'SMA aprobado' : 'Sigue practicando') : 'Práctica terminada'}</h3>
      <button onClick={() => exam && !lesson.progress?.sma_passed ? onPractice() : start(category)}>{exam && !lesson.progress?.sma_passed ? 'Volver a práctica' : 'Comenzar de nuevo'}</button>
    </div>}
  </section>;
}
