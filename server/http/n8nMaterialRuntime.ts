import { createLumoStudyApp } from "./lumoStudyApp";
import { runNextMaterialJob } from "../study/lessonMaterialWorker";
import { resolveServerPort } from "../config/serverPort";
import { getCourseRepository } from "../persistence/persistenceGateway";
import { createSupabaseServerClient } from "../persistence/supabaseServerClient";

process.env.LUMOSTUDY_PERSISTENCE_MODE ??= "supabase";
getCourseRepository();
const app = createLumoStudyApp();
let busy = false;

app.post("/internal/n8n/material-worker", async (_req, res) => {
  if (busy) return res.json({ status: "running" });
  busy = true;
  try {
    const { data, error } = await createSupabaseServerClient()
      .from("lesson_material_jobs").select("material_id")
      .or(`state.eq.queued,and(state.eq.running,lease_until.lt.${new Date().toISOString()})`).limit(1);
    if (error) throw error;
    if (!data.length) {
      busy = false;
      return res.json({ status: "idle" });
    }
    console.info("[n8n] Turno de procesamiento aceptado.");
    void runNextMaterialJob(45 * 60_000).finally(() => { busy = false; });
    return res.status(202).json({ status: "accepted" });
  } catch {
    busy = false;
    return res.status(503).json({ status: "queue_unavailable" });
  }
});

app.listen(resolveServerPort(), "0.0.0.0", () => console.info("Motor de LumoStudy disponible para n8n."));
