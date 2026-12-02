import { getActiveModel } from "./modelConfig";
import { readLocalAiStream } from "./localAiStream";

export interface StructuredGenerationOptions {
  prompt: string;
  systemInstruction?: string;
  schema?: object;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export class AIProviderRequestError extends Error {
  constructor(message: string, public readonly status?: number, public readonly invalidOutput = false, public readonly outputTruncated = false) {
    super(message);
    this.name = "AIProviderRequestError";
  }
}

// USD per million tokens. Applies to every route for the pinned model.
const maxPrice = { prompt: 0.06, completion: 0.30 };
const defaultMaxTokens = 8192;
const hardMaxTokens = 16384;

interface OpenRouterResponse {
  id?: string;
  usage?: { total_tokens?: number; cost?: number };
  error?: { code?: number };
  choices?: Array<{ finish_reason?: string; message?: { content?: unknown } }>;
}

export async function generateStructuredJson(options: StructuredGenerationOptions): Promise<string> {
  const localUrl = process.env.LUMOSTUDY_LOCAL_AI_URL?.trim();
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!localUrl && !apiKey) throw new Error("OPENROUTER_API_KEY no configurada.");

  const provider = localUrl ? "Qwen" : "OpenRouter";
  const timeout = AbortSignal.timeout(localUrl ? 25 * 60_000 : 120_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  const response = await fetch(localUrl || "https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      ...(!localUrl ? { Authorization: `Bearer ${apiKey}` } : {}),
      "Content-Type": "application/json",
      "X-Title": "LumoStudy Skill"
    },
    body: JSON.stringify({
      model: getActiveModel(),
      messages: [
        ...(options.systemInstruction ? [{ role: "system", content: options.systemInstruction }] : []),
        { role: "user", content: options.prompt }
      ],
      temperature: options.temperature ?? 0.1,
      max_tokens: Math.min(options.maxTokens ?? defaultMaxTokens, hardMaxTokens),
      stream: Boolean(localUrl),
      ...(!localUrl ? {
        provider: { require_parameters: true, max_price: maxPrice },
        reasoning: { effort: "low", exclude: true }
      } : { chat_template_kwargs: { enable_thinking: false } }),
      ...(options.schema ? {
        response_format: {
          type: "json_schema",
          json_schema: { name: "lumostudy_response", strict: false, schema: options.schema }
        }
      } : {})
    }),
    signal
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new AIProviderRequestError(`${provider} rechazó la solicitud (${response.status}).`, response.status);
  }

  let data: OpenRouterResponse;
  try {
    data = localUrl ? await readLocalAiStream(response) : await response.json();
  } catch (error) {
    if (signal.aborted) throw signal.reason;
    throw new AIProviderRequestError(`${provider} devolvió una respuesta inválida.`, undefined, true);
  }
  if (!localUrl && data?.id && data.usage) {
    console.info("[OpenRouter] Uso confirmado", { id: data.id, tokens: data.usage.total_tokens, costUsd: data.usage.cost });
  }
  if (data?.error) {
    const status = typeof data.error.code === "number" ? data.error.code : undefined;
    throw new AIProviderRequestError(`${provider} informó un error durante la generación.`, status);
  }
  const choice = data?.choices?.[0];
  if (choice?.finish_reason === "length") {
    throw new AIProviderRequestError(`${provider} alcanzó el límite de salida antes de completar la respuesta.`, undefined, true, true);
  }
  if (typeof choice?.message?.content !== "string" || !choice.message.content.trim()) {
    throw new AIProviderRequestError(`${provider} devolvió una respuesta vacía.`, undefined, true);
  }
  return choice.message.content;
}
