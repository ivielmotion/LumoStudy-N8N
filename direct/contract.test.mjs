import assert from 'node:assert/strict';
import test from 'node:test';
import { materializeDraft, mergeDrafts, splitSource, validateDraft } from './generation.mjs';

const text = 'La fotosíntesis transforma energía luminosa en energía química. Las plantas liberan oxígeno.';
const draft = {
  concepts: [{ key: 'energia', title: 'Fotosíntesis', definition: 'Transforma energía luminosa en química.', example: 'Una planta al sol.', quote: 'La fotosíntesis transforma energía luminosa en energía química.' }],
  practice_items: [
    { kind: 'flashcard', concept_key: 'energia', prompt: '¿Qué energía produce?', options: [], answer: 'Energía química.', explanation: 'Convierte energía de la luz.' },
    { kind: 'quiz', concept_key: 'energia', prompt: '¿En qué se transforma la luz?', options: ['Calor', 'Energía química', 'Sonido'], answer: 'Energía química', explanation: 'La planta almacena energía química.' },
  ],
  sma_questions: [{ concept_key: 'energia', prompt: '¿Qué tipo de energía almacena una planta gracias a la luz?', options: ['Química', 'Mecánica', 'Sonora'], answer: 'Química', explanation: 'La luz se transforma en energía química.', evidence_quote: 'La fotosíntesis transforma energía luminosa en energía química.' }],
};

test('acepta actividades, examen y citas verificadas', () => {
  assert.equal(validateDraft(draft, text).sma_questions.length, 1);
});
test('rechaza citas inventadas, conceptos sin práctica y opciones incoherentes', () => {
  assert.throws(() => validateDraft({ ...draft, sma_questions: [{ ...draft.sma_questions[0], evidence_quote: 'Este texto no existe.' }] }, text), /cita/i);
  assert.throws(() => validateDraft({ ...draft, practice_items: draft.practice_items.slice(0, 1) }, text), /quiz/i);
  assert.throws(() => validateDraft({ ...draft, sma_questions: [{ ...draft.sma_questions[0], answer: 'Eléctrica' }] }, text), /opciones/i);
});
test('separa un TXT largo y mantiene referencias al reunir bloques', () => {
  assert.equal(splitSource(text, 40).join(''), text);
  const merged = mergeDrafts([{ block: 0, draft }, { block: 1, draft }]);
  assert.equal(merged.concepts.length, 1);
  assert.ok(merged.practice_items.every(item => item.concept_key === merged.concepts[0].key));
  assert.equal(new Set(merged.practice_items.map(item => item.id)).size, merged.practice_items.length);
});
test('convierte referencias del modelo en citas literales del TXT', () => {
  const options = item => ({
    ...item, choices:Object.fromEntries(item.options.map((choice,index) => ['ABC'[index],choice])),
    correct_option:'ABC'[item.options.indexOf(item.answer)],
  });
  const raw = {
    topics: [{
      ...draft.concepts[0], quote_ref: 'f1',
      flashcard:draft.practice_items[0], quiz:options(draft.practice_items[1]),
      exam:{...options(draft.sma_questions[0]), evidence_ref:'f1'},
    }],
  };
  assert.equal(validateDraft(materializeDraft(raw, text), text).concepts[0].quote, draft.concepts[0].quote);
  assert.throws(() => validateDraft(materializeDraft(raw, 'Otro documento.'), text), /cita/i);
});
