import { send } from "@vercel/queue";
import { runNextMaterialJob } from "./lessonMaterialWorker";

export const lessonMaterialTopic = "lumostudy-material";
export type MaterialQueueMessage = { lessonId: string; materialId: string };

export async function wakeMaterialQueue(lessonId: string, materialId: string) {
  const webhook = process.env.LUMOSTUDY_N8N_WAKE_URL;
  if (webhook) {
    // Supabase already has the job. The scheduled n8n trigger covers a missed wake-up.
    void fetch(webhook, { method: "POST", signal: AbortSignal.timeout(5_000) })
      .then(response => { if (!response.ok) throw new Error(String(response.status)); })
      .catch(() => console.warn("[Material] n8n retomará el trabajo en el siguiente turno."));
    return;
  }
  if (process.env.VERCEL === "1") {
    await send<MaterialQueueMessage>(lessonMaterialTopic, { lessonId, materialId });
  } else {
    void runNextMaterialJob();
  }
}
