interface CompletionChunk {
  choices?: Array<{ delta?: { content?: string }; finish_reason?: string }>;
  error?: { code?: number };
}

export async function readLocalAiStream(response: Response) {
  if (!response.body) throw new Error("Qwen no abrió una respuesta.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let content = "";
  let finishReason: string | undefined;
  let providerError: CompletionChunk["error"];

  function readLine(line: string) {
    if (!line.startsWith("data:")) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === "[DONE]") return;
    const chunk: CompletionChunk = JSON.parse(payload);
    if (chunk.error) providerError = chunk.error;
    const choice = chunk.choices?.[0];
    if (choice?.delta?.content) content += choice.delta.content;
    if (choice?.finish_reason) finishReason = choice.finish_reason;
  }

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = (pending + decoder.decode(value, { stream: true })).split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) readLine(line);
    }
    readLine(pending + decoder.decode());
  } finally {
    reader.releaseLock();
  }

  if (!finishReason && !providerError) throw new Error("Qwen interrumpió su respuesta.");
  return {
    error: providerError,
    choices: [{ finish_reason: finishReason, message: { content } }],
  };
}
