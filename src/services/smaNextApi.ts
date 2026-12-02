import { fetchLumoApi } from "./apiTransport";
import type { SmaNextView } from "../smaNextTypes";

async function request<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetchLumoApi(path, {
    signal,
    ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {})
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "No se pudo abrir el examen SMA.");
  return payload as T;
}

export function smaNextApi(courseId: string, unitId: string) {
  const base = "/api/courses/" + encodeURIComponent(courseId) + "/units/" + encodeURIComponent(unitId) + "/sma-next";
  return {
    load: (signal: AbortSignal) => request<{ attempt: SmaNextView | null }>(base, undefined, signal),
    prepare: (body: { previousId?: string }) => request<{ attempt: SmaNextView }>(base + "/prepare", body),
    answer: (body: { attemptId: string; questionId: string; submissionId: string; answer: string }) =>
      request<{ attempt: SmaNextView }>(base + "/answer", body)
  };
}

export function fetchSmaNextStatus(signal: AbortSignal) {
  return request<{ enabled: boolean }>("/api/sma-next/status", undefined, signal);
}
