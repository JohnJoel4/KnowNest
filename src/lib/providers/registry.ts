import { anthropic } from "./anthropic";
import { gemini } from "./gemini";
import { mock } from "./mock";
import { openai } from "./openai";
import type { ProviderAdapter, ProviderId } from "./types";

const ADAPTERS: Record<ProviderId, ProviderAdapter> = { openai, anthropic, gemini, mock };

/** Providers a user can configure. The mock provider exists only when explicitly enabled for tests. */
export function enabledProviders(): ProviderId[] {
  const list: ProviderId[] = ["openai", "anthropic", "gemini"];
  if (process.env.ENABLE_MOCK_PROVIDER === "1") list.push("mock");
  return list;
}

export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === "string" && (enabledProviders() as string[]).includes(value);
}

export function getAdapter(id: ProviderId): ProviderAdapter {
  return ADAPTERS[id];
}
