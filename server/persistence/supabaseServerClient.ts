import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseReadResilientFetch } from "./supabaseResilience";

export function createSupabaseServerClient(): SupabaseClient {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseServiceKey) {
    throw new Error(
      "Configuración inválida de Supabase: Las variables SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY son obligatorias en el entorno del servidor."
    );
  }

  const originKey = process.env.SUPABASE_ORIGIN_KEY;
  const resilientFetch = createSupabaseReadResilientFetch();
  const nativeRest = process.env.LUMOSTUDY_NATIVE_POSTGREST === "1";
  return createClient(supabaseUrl, supabaseServiceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false
    },
    global: {
      fetch: nativeRest ? (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input);
        if (url.origin === new URL(supabaseUrl).origin && url.pathname.startsWith("/rest/v1/")) {
          url.pathname = url.pathname.slice("/rest/v1".length);
        }
        return resilientFetch(input instanceof Request ? new Request(url, input) : url, init);
      } : resilientFetch,
      headers: originKey ? { "X-LumoStudy-Origin": originKey } : undefined
    }
  });
}
