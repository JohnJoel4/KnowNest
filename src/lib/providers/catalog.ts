import type { ModelInfo, ProviderId } from "./types";

/**
 * Suggested models shown before a key is validated, and the default choice per
 * provider. Once a key is saved, the live model list from the provider is used.
 */
export const SUGGESTED_MODELS: Record<ProviderId, ModelInfo[]> = {
  openai: [
    { id: "gpt-6.2-sol", label: "GPT-6.2 Sol" },
    { id: "gpt-6.1-terra", label: "GPT-6.1 Terra" },
    { id: "gpt-6-luna", label: "GPT-6 Luna" },
    { id: "gpt-6.3-astra", label: "GPT-6.3 Astra" },
  ],
  anthropic: [
    { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
    { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
  ],
  gemini: [
    { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
    { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen" },
    { id: "gemini-4-carbon", label: "Gemini 4 Carbon" },
  ],
  mock: [
    { id: "mock-fast", label: "Mock Fast" },
    { id: "mock-slow", label: "Mock Slow" },
    { id: "mock-error", label: "Mock Error" },
  ],
};

export const PROVIDER_META: Record<ProviderId, { name: string; keyUrl: string; docsUrl: string; keyPrefix: string; billingUrl: string }> = {
  openai: {
    name: "OpenAI",
    keyUrl: "https://platform.openai.com/api-keys",
    docsUrl: "https://platform.openai.com/docs/quickstart",
    billingUrl: "https://platform.openai.com/settings/organization/billing/overview",
    keyPrefix: "sk-",
  },
  anthropic: {
    name: "Anthropic",
    keyUrl: "https://console.anthropic.com/settings/keys",
    docsUrl: "https://docs.anthropic.com/en/api/getting-started",
    billingUrl: "https://console.anthropic.com/settings/billing",
    keyPrefix: "sk-ant-",
  },
  gemini: {
    name: "Google Gemini",
    keyUrl: "https://aistudio.google.com/app/apikey",
    docsUrl: "https://ai.google.dev/gemini-api/docs/api-key",
    billingUrl: "https://aistudio.google.com/usage",
    keyPrefix: "AIza",
  },
  mock: { name: "Mock (testing)", keyUrl: "", docsUrl: "", billingUrl: "", keyPrefix: "mock-" },
};

/**
 * Published list prices in USD per one million tokens (standard tier, short
 * context), checked on 2026-12-13. Matched by longest model id prefix.
 * Costs computed from this table are estimates only: provider invoices are
 * the source of truth (cached input, long context, batch and regional pricing
 * all change the real amount).
 */
export const PRICING_AS_OF = "2026-12-13";
const PRICES: Record<string, { input: number; output: number }> = {
  "gpt-6.3-astra": { input: 8, output: 40 },
  "gpt-6.2-sol": { input: 2, output: 10 },
  "gpt-6.1-terra": { input: 1, output: 5 },
  "gpt-6-luna": { input: 0.1, output: 0.5 },
  "gpt-5.6-sol": { input: 5, output: 30 },
  "gpt-5.6-terra": { input: 2, output: 12 },
  "claude-fable-5-2": { input: 8, output: 40 },
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-opus-5": { input: 5, output: 25 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-sonnet-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "gemini-4-carbon": { input: 4, output: 20 },
  "gemini-4-neon": { input: 3, output: 15 },
  "gemini-4-hydrogen": { input: 1.5, output: 7.5 },
  "gemini-3.8-flash": { input: 0.75, output: 3.75 },
  "gemini-3.6-flash": { input: 0.75, output: 3.75 },
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gemini-3.1-flash-lite": { input: 0.25, output: 1.5 },
  "gemini-3.1-pro": { input: 2, output: 12 },
  "text-embedding-3-small": { input: 0.02, output: 0 },
  "text-embedding-3-large": { input: 0.13, output: 0 },
  "gemini-embedding-001": { input: 0.15, output: 0 },
  "mock-": { input: 0, output: 0 },
};

export function priceFor(model: string): { input: number; output: number } | null {
  let best: string | null = null;
  for (const prefix of Object.keys(PRICES)) {
    if (model.startsWith(prefix) && (!best || prefix.length > best.length)) best = prefix;
  }
  return best ? PRICES[best] : null;
}

export function estimateCostUsd(model: string, inputTokens?: number | null, outputTokens?: number | null): number | null {
  const price = priceFor(model);
  if (!price || inputTokens == null) return null;
  if (outputTokens == null && price.output > 0) return null;
  return (inputTokens * price.input + (outputTokens ?? 0) * price.output) / 1_000_000;
}
