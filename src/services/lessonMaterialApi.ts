import { fetchLumoApi } from "./apiTransport";
import type { Lesson, StudyPackage, StudySession } from "../types";

export interface LessonMaterialResult {
  success: boolean;
  material: { id: string; title: string; fileName: string; uploadedAt: string };
  lesson: Lesson;
  studyPackage?: StudyPackage;
  studySession?: StudySession;
  stage?: "complete" | "activities";
}

export class LessonMaterialRequestError extends Error {
  constructor(message: string, public readonly materialId?: string) {
    super(message);
  }
}

export async function readLessonMaterialResult(response: Response): Promise<LessonMaterialResult> {
  if (response.ok) return response.json();
  const details = await response.json().catch(() => ({}));
  const message = details.error === "DUPLICATE_MATERIAL"
    ? "Ya hay un archivo con ese nombre. Si quedó con error, usa Reintentar en la lección."
    : details.error || "No se pudo procesar el material.";
  throw new LessonMaterialRequestError(message,
    details.retryable === true && typeof details.materialId === "string" ? details.materialId : undefined);
}

const processingUrl = (lessonId: string, materialId: string) =>
  `/api/lessons/${encodeURIComponent(lessonId)}/materials/${encodeURIComponent(materialId)}/processing`;

export async function checkLessonMaterialPending(lessonId: string, materialId: string, signal: AbortSignal) {
  const status = await fetchLumoApi(processingUrl(lessonId, materialId), { signal, cache: "no-store" });
  if (status.status >= 500) return undefined;
  return status.status === 202;
}

function waitForStatusCheck(signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", cancel);
      resolve();
    }, 4_000);
    signal?.addEventListener("abort", cancel, { once: true });
  });
}

export async function waitForLessonMaterial(response: Response, lessonId: string, signal?: AbortSignal) {
  if (response.status !== 202) return readLessonMaterialResult(response);
  const { materialId } = await response.json();
  if (typeof materialId !== "string") throw new Error("El servidor no identificó el material guardado.");

  let failures = 0;
  for (;;) {
    await waitForStatusCheck(signal);
    let status: Response | undefined;
    try {
      status = await fetchLumoApi(processingUrl(lessonId, materialId), { signal, cache: "no-store" });
    } catch {
      signal?.throwIfAborted();
    }
    if (status?.status === 202) {
      failures = 0;
      continue;
    }
    if (status && status.status < 500) return readLessonMaterialResult(status);
    if (++failures >= 3) {
      throw new LessonMaterialRequestError("Se perdió la conexión. Puedes volver a consultar el material guardado.", materialId);
    }
  }
}

export async function retryLessonMaterial(lessonId: string, materialId: string, signal?: AbortSignal) {
  const response = await fetchLumoApi(
    `/api/lessons/${encodeURIComponent(lessonId)}/materials/${encodeURIComponent(materialId)}/retry`,
    { method: "POST", signal }
  );
  return waitForLessonMaterial(response, lessonId, signal);
}
