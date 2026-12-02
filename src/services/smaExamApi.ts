import { fetchLumoApi } from "./apiTransport";
import {
  SmaExamAnswer,
  SmaExamAttempt,
  SmaExamEvaluation,
  SmaExamPackage,
  SmaExamPublicInteraction,
  SmaExamPublicPackage,
  SmaExamWorkspace
} from "../smaExamTypes";

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetchLumoApi(url, { headers: { "Content-Type": "application/json" }, ...init });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "No se pudo comunicar con el examen SMA.");
  return payload as T;
}

export function fetchSmaExamWorkspace(courseId: string, unitId: string): Promise<SmaExamWorkspace> {
  return requestJson<SmaExamWorkspace>(`/api/courses/${encodeURIComponent(courseId)}/units/${encodeURIComponent(unitId)}/sma-exam/workspace`);
}

export function prepareSmaExam(courseId: string, unitId: string): Promise<{ success: boolean; package: SmaExamPublicPackage }> {
  return requestJson(`/api/courses/${encodeURIComponent(courseId)}/units/${encodeURIComponent(unitId)}/sma-exam/prepare`, { method: "POST", body: JSON.stringify({}) });
}

export function startSmaExam(courseId: string, unitId: string): Promise<{ attempt: SmaExamAttempt; package: SmaExamPublicPackage }> {
  return requestJson(`/api/courses/${encodeURIComponent(courseId)}/units/${encodeURIComponent(unitId)}/sma-exam/attempts`, { method: "POST", body: JSON.stringify({}) });
}

export function fetchSmaExamAttempt(courseId: string, unitId: string, attemptId: string): Promise<{ attempt: SmaExamAttempt; package: SmaExamPublicPackage | null }> {
  return requestJson(`/api/courses/${encodeURIComponent(courseId)}/units/${encodeURIComponent(unitId)}/sma-exam/attempts/${encodeURIComponent(attemptId)}`);
}

export function submitSmaExamAnswer(
  courseId: string,
  unitId: string,
  attemptId: string,
  interactionId: string,
  responseText: string,
  submissionKey: string
): Promise<{
  answer: SmaExamAnswer;
  evaluation: SmaExamEvaluation;
  attempt: SmaExamAttempt;
  nextInteraction: SmaExamPublicInteraction | null;
  package: SmaExamPublicPackage;
}> {
  return requestJson(`/api/courses/${encodeURIComponent(courseId)}/units/${encodeURIComponent(unitId)}/sma-exam/attempts/${encodeURIComponent(attemptId)}/interactions/${encodeURIComponent(interactionId)}/answer`, {
    method: "POST",
    body: JSON.stringify({ responseText, submissionKey })
  });
}
