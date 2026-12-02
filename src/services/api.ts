import { fetchLumoApi } from "./apiTransport";
import { waitForLessonMaterial } from "./lessonMaterialApi";
import { ProcessedDocument, TutorMessage, Course, CourseUnit, Lesson, SourceMaterial, StudyPackage, StudySession, TutorStudyContextRequest, CourseLearningState, StudyActivityOutcome } from '../types';

export async function processDocumentFile(
  fileName: string,
  textContent: string,
  signal?: AbortSignal
): Promise<ProcessedDocument> {
  let response: Response;
  try {
    response = await fetchLumoApi('/api/documents/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName, fileType: 'text/plain', textContent }),
      signal
    });
  } catch (netErr) {
    if (signal?.aborted) throw netErr;
    throw new Error('Error de conexión con el servidor. Verifica tu red e inténtalo de nuevo.');
  }

  let data: any;
  const contentType = response.headers.get('content-type') || '';

  if (contentType.includes('application/json')) {
    try {
      data = await response.json();
    } catch (e) {
      throw new Error('Respuesta del servidor no válida. Por favor, reintenta subir el archivo.');
    }
  } else {
    throw new Error('El servidor no pudo procesar la solicitud. Verifica que el archivo TXT sea legible.');
  }

  if (!response.ok || !data.success) {
    throw new Error(data.error || 'Error al procesar el documento.');
  }

  return data.document;
}

export async function sendTutorChatMessage(
  documentTitle: string,
  documentContext: string,
  userMessage: string,
  explanationMode: 'socratic' | 'simplified' | 'academic',
  history: TutorMessage[],
  studyContextRequest?: TutorStudyContextRequest
): Promise<{ reply: string; citations: { quote: string; section: string; courseKnowledgeItemIds?: string[] }[]; suggestedFollowups: string[] }> {
  let response: Response;
  try {
    response = await fetchLumoApi('/api/tutor/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        documentTitle,
        documentContext,
        userMessage,
        explanationMode,
        history,
        studyContextRequest
      })
    });
  } catch (netErr: any) {
    throw new Error('Error de conexión con el servicio del tutor. Inténtalo de nuevo.');
  }

  let data: any;
  const contentType = response.headers.get('content-type') || '';

  if (contentType.includes('application/json')) {
    try {
      data = await response.json();
    } catch (e) {
      throw new Error('Respuesta del tutor en formato no válido.');
    }
  } else {
    throw new Error('El servicio de tutoría no se encuentra disponible temporalmente.');
  }

  if (!response.ok) {
    throw new Error(data.error || 'Error en la respuesta del tutor Spark.E');
  }

  if (!data || typeof data.reply !== 'string' || data.reply.trim() === '') {
    throw new Error('El Tutor devolvió una respuesta vacía o incompleta.');
  }

  return data;
}

// -------------------------------------------------------------
// APIs de Cursos, Unidades, Lecciones y Materiales
// -------------------------------------------------------------

async function throwApiError(response: Response, fallback: string): Promise<never> {
  const errorData = await response.json().catch(() => ({}));
  throw new Error(errorData.error || fallback);
}

export async function fetchCourses(): Promise<Course[]> {
  const res = await fetchLumoApi('/api/courses');
  if (!res.ok) await throwApiError(res, 'No se pudieron cargar los cursos');
  return res.json();
}

export async function fetchCourseHierarchy(courseId: string, preferredLessonId?: string | null): Promise<any> {
  const query = preferredLessonId ? `?preloadLessonId=${encodeURIComponent(preferredLessonId)}` : '';
  const res = await fetchLumoApi(`/api/courses/${courseId}/hierarchy${query}`);
  if (!res.ok) await throwApiError(res, 'No se pudo cargar el contenido del curso');
  return res.json();
}

export async function createCourse(title: string, description: string): Promise<Course> {
  const res = await fetchLumoApi('/api/courses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, description })
  });
  if (!res.ok) await throwApiError(res, 'No se pudo crear el curso');
  return res.json();
}

export async function deleteCourse(courseId: string): Promise<void> {
  const res = await fetchLumoApi(`/api/courses/${courseId}`, {
    method: 'DELETE'
  });
  if (!res.ok) await throwApiError(res, 'Error al eliminar el curso');
}

export async function createUnit(courseId: string, title: string): Promise<CourseUnit> {
  const res = await fetchLumoApi(`/api/courses/${courseId}/units`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title })
  });
  if (!res.ok) await throwApiError(res, 'No se pudo crear la unidad');
  return res.json();
}

export async function createLesson(unitId: string, title: string): Promise<Lesson> {
  const res = await fetchLumoApi(`/api/units/${unitId}/lessons`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title })
  });
  if (!res.ok) await throwApiError(res, 'No se pudo crear la lección');
  return res.json();
}

export function submitLessonMaterial(lessonId: string, fileName: string, textContent: string, signal?: AbortSignal) {
  return fetchLumoApi(`/api/lessons/${lessonId}/materials`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName, fileType: 'text/plain', textContent }),
    signal
  });
}

export async function uploadMaterialToLesson(lessonId: string, fileName: string, textContent: string, signal?: AbortSignal) {
  const response = await submitLessonMaterial(lessonId, fileName, textContent, signal);
  return waitForLessonMaterial(response, lessonId, signal);
}

export async function deleteMaterial(materialId: string): Promise<void> {
  const res = await fetchLumoApi(`/api/materials/${materialId}`, { method: 'DELETE' });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'No se pudo eliminar el material');
  }
}

export async function renameCourse(courseId: string, title: string): Promise<Course> {
  const res = await fetchLumoApi(`/api/courses/${courseId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title })
  });
  if (!res.ok) await throwApiError(res, 'No se pudo renombrar el curso');
  return res.json();
}

export async function renameUnit(unitId: string, title: string): Promise<any> {
  const res = await fetchLumoApi(`/api/units/${unitId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title })
  });
  if (!res.ok) await throwApiError(res, 'No se pudo renombrar la unidad');
  return res.json();
}

export async function deleteUnit(unitId: string): Promise<void> {
  const res = await fetchLumoApi(`/api/units/${unitId}`, { method: 'DELETE' });
  if (!res.ok) await throwApiError(res, 'Error al eliminar la unidad');
}

export async function renameLesson(lessonId: string, title: string): Promise<any> {
  const res = await fetchLumoApi(`/api/lessons/${lessonId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title })
  });
  if (!res.ok) await throwApiError(res, 'No se pudo renombrar la lección');
  return res.json();
}

export async function deleteLesson(lessonId: string): Promise<void> {
  const res = await fetchLumoApi(`/api/lessons/${lessonId}`, { method: 'DELETE' });
  if (!res.ok) await throwApiError(res, 'Error al eliminar la lección');
}

export async function fetchActiveModel(): Promise<{ activeModel: string; provider: string; configured: boolean }> {
  const res = await fetchLumoApi('/api/active-model');
  if (!res.ok) await throwApiError(res, 'No se pudo consultar OpenRouter');
  return res.json();
}

export async function fetchStudyPackage(lessonId: string): Promise<{ status: 'ready' | 'stale' | 'missing' | 'error'; studyPackage?: StudyPackage }> {
  const res = await fetchLumoApi(`/api/lessons/${lessonId}/study-package`);
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Error al obtener el paquete de estudio');
  }
  return res.json();
}

export async function generateStudyPackage(lessonId: string, signal?: AbortSignal): Promise<{
  success: boolean;
  studyPackage?: StudyPackage;
}> {
  const res = await fetchLumoApi(`/api/lessons/${lessonId}/study-package/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal
  });
  if (res.status === 202) return waitForLessonMaterial(res, lessonId, signal);
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'No se pudieron preparar las actividades de estudio');
  }
  return res.json();
}

export async function fetchStudySession(lessonId: string): Promise<{ success: boolean; session: StudySession; deliveryState: any }> {
  const res = await fetchLumoApi(`/api/lessons/${lessonId}/study-session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Error al crear la sesión de estudio');
  }
  return res.json();
}

export async function fetchStudySessionOutcomeState(
  lessonId: string,
  sessionId: string
): Promise<{ success: boolean; sessionId: string; hasPersistedOutcomes: boolean; completedActivityIds: string[] }> {
  const res = await fetchLumoApi(`/api/lessons/${lessonId}/study-sessions/${sessionId}/outcomes`);
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'No se pudo comprobar el estado de la sesión');
  }
  return res.json();
}

export async function fetchCourseLearningState(courseId: string): Promise<CourseLearningState> {
  const res = await fetchLumoApi(`/api/courses/${courseId}/learning-state`);
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Error al obtener el estado de aprendizaje del curso');
  }
  return res.json();
}

export async function submitStudyActivityOutcome(
  outcome: StudyActivityOutcome,
  gamification?: Partial<import('../types').GamificationEvent>
): Promise<{
  success: boolean;
  savedOutcome: StudyActivityOutcome;
  srsSummary?: import('../types').SRSSummary;
  gamificationState: import('../types').GamificationState;
  status: string;
}> {
  const res = await fetchLumoApi(`/api/lessons/${outcome.lessonId}/study-outcomes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...outcome, gamification })
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Error al enviar el resultado de la práctica');
  }
  return res.json();
}

// -------------------------------------------------------------
// Fase 9: API del Dominio de Repaso de Unidad
// -------------------------------------------------------------

export async function fetchUnitReviewWorkspace(
  courseId: string,
  unitId: string
): Promise<{
  unitId: string;
  courseId: string;
  status: import('../types').ReviewMasteryStatus;
  hasPackage: boolean;
  packageStatus: 'ready' | 'stale' | 'missing' | 'error';
  reviewPackage: import('../types').ReviewPackage | null;
  courseKnowledge?: import('../types').CourseKnowledge | null;
  deliveryState: import('../types').ReviewPackageDeliveryState | null;
  latestSession: import('../types').ReviewSession | null;
  masterySummary: import('../types').UnitMasterySummary;
  recentOutcomes: import('../types').ReviewActivityOutcome[];
}> {
  const res = await fetchLumoApi(`/api/courses/${courseId}/units/${unitId}/review/workspace`);
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Error al obtener espacio de trabajo de la unidad');
  }
  return res.json();
}

export async function fetchUnitReviewStatus(
  courseId: string,
  unitId: string
): Promise<{
  unitId: string;
  courseId: string;
  status: import('../types').ReviewMasteryStatus;
  masterySummary: import('../types').UnitMasterySummary;
  hasPackage: boolean;
  packageStatus: 'ready' | 'stale' | 'missing' | 'error';
}> {
  const res = await fetchLumoApi(`/api/courses/${courseId}/units/${unitId}/review/status`);
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Error al obtener estado de repaso de la unidad');
  }
  return res.json();
}

export async function fetchUnitReviewPackage(
  courseId: string,
  unitId: string
): Promise<{
  status: 'ready' | 'stale' | 'missing' | 'error';
  reviewPackage?: import('../types').ReviewPackage;
}> {
  const res = await fetchLumoApi(`/api/courses/${courseId}/units/${unitId}/review/package`);
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Error al obtener el paquete de repaso');
  }
  return res.json();
}

export async function generateUnitReviewPackage(
  courseId: string,
  unitId: string
): Promise<{
  success: boolean;
  reviewPackage?: import('../types').ReviewPackage;
}> {
  const res = await fetchLumoApi(`/api/courses/${courseId}/units/${unitId}/review/package/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Error al generar el paquete de repaso de la unidad');
  }
  return res.json();
}

export async function fetchUnitReviewSession(
  courseId: string,
  unitId: string
): Promise<{
  session: import('../types').ReviewSession;
  deliveryState: import('../types').ReviewPackageDeliveryState;
  reviewPackage: import('../types').ReviewPackage;
}> {
  const res = await fetchLumoApi(`/api/courses/${courseId}/units/${unitId}/review/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Error al crear la sesión de repaso de la unidad');
  }
  return res.json();
}

export async function submitUnitReviewOutcome(
  courseId: string,
  unitId: string,
  outcome: Partial<import('../types').ReviewActivityOutcome> & {
    idempotencyKey: string;
    packageId: string;
    sessionId: string;
    activityId: string;
    kind: import('../types').StudyActivity['kind'];
    evalLevel: import('../types').ReviewEvalLevel;
    score: number;
  },
  gamification?: Partial<import('../types').GamificationEvent>
): Promise<{
  success: boolean;
  savedOutcome: import('../types').ReviewActivityOutcome;
  masterySummary?: import('../types').UnitMasterySummary;
  srsSummary?: import('../types').SRSSummary;
  gamificationState: import('../types').GamificationState;
  status: string;
}> {
  const res = await fetchLumoApi(`/api/courses/${courseId}/units/${unitId}/review/outcomes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...outcome, gamification })
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Error al guardar el resultado de repaso');
  }
  return res.json();
}

export async function fetchUnitMastery(
  courseId: string,
  unitId: string
): Promise<import('../types').UnitMasterySummary> {
  const res = await fetchLumoApi(`/api/courses/${courseId}/units/${unitId}/review/mastery`);
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Error al obtener el resumen de dominio de la unidad');
  }
  return res.json();
}

// -------------------------------------------------------------
// APIs de Gamificación y Reinicio de Progreso (Fase 1 y 2)
// -------------------------------------------------------------

export async function fetchGamificationState(
  courseId?: string,
  profileId?: string
): Promise<import('../types').GamificationState> {
  const params = new URLSearchParams();
  if (profileId) params.set('profileId', profileId);
  const query = params.toString() ? `?${params.toString()}` : '';
  const url = courseId
    ? `/api/courses/${encodeURIComponent(courseId)}/gamification/state${query}`
    : `/api/gamification/state${query}`;
  const res = await fetchLumoApi(url);
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Error al obtener el estado de gamificación');
  }
  const data = await res.json();
  return data.state;
}

export async function recordGamificationEventApi(
  event: import('../types').GamificationEvent,
  profileId?: string
): Promise<{ event: import('../types').GamificationEvent; state: import('../types').GamificationState }> {
  const res = await fetchLumoApi('/api/gamification/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event, profileId })
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Error al registrar evento de gamificación');
  }
  return res.json();
}

export async function resetUnitProgressApi(
  courseId: string,
  unitId: string,
  profileId?: string
): Promise<{
  success: boolean;
  clearedLessonOutcomesCount: number;
  clearedUnitOutcomesCount: number;
  clearedSessionsCount: number;
  clearedGamificationEventsCount: number;
  updatedGamificationState: import('../types').GamificationState;
}> {
  const res = await fetchLumoApi(`/api/courses/${courseId}/units/${unitId}/reset-progress`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profileId })
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Error al reiniciar el progreso de la unidad');
  }
  return res.json();
}

export async function fetchSRSSummary(
  courseId: string,
  profileId?: string,
  scope?: { unitId?: string; lessonId?: string }
): Promise<import('../types').SRSSummary> {
  const params = new URLSearchParams();
  if (profileId) params.set('profileId', profileId);
  if (scope?.unitId) params.set('unitId', scope.unitId);
  if (scope?.lessonId) params.set('lessonId', scope.lessonId);
  const query = params.toString() ? `?${params.toString()}` : '';
  const res = await fetchLumoApi(`/api/courses/${courseId}/srs/summary${query}`);
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Error al obtener resumen de SRS');
  }
  const data = await res.json();
  return data.summary;
}

export async function reconstructSRS(courseId: string, profileId?: string): Promise<import('../types').SRSSummary> {
  const res = await fetchLumoApi(`/api/courses/${courseId}/srs/reconstruct`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profileId })
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Error al reconstruir proyección de SRS');
  }
  const data = await res.json();
  return data.summary;
}
