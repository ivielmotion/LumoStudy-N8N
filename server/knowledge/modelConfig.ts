import { AI_MODEL, AI_PROVIDER } from "../../src/config/aiProviderConfig";

export function getActiveModel(): string {
  return process.env.LUMOSTUDY_LOCAL_AI_MODEL?.trim() || AI_MODEL;
}

export function getActiveProvider(): typeof AI_PROVIDER {
  return AI_PROVIDER;
}

export function isAiConfigured(): boolean {
  return Boolean(process.env.LUMOSTUDY_LOCAL_AI_URL?.trim() || process.env.OPENROUTER_API_KEY?.trim());
}
