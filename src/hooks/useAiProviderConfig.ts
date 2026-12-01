import { useEffect, useState } from "react";
import { fetchActiveModel } from "../services/api";

export function useAiProviderConfig(enabled = true) {
  const [config, setConfig] = useState<Awaited<ReturnType<typeof fetchActiveModel>> | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let mounted = true;
    fetchActiveModel()
      .then(data => { if (mounted) setConfig(data); })
      .catch(() => { if (mounted) setConfig(null); });
    return () => { mounted = false; };
  }, [enabled]);

  return config;
}
