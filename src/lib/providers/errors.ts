import { ProviderError, type ProviderErrorCode, type ProviderId } from "./types";

const KEY_PATTERN = /(sk-[A-Za-z0-9_\-]{6,}|sk-ant-[A-Za-z0-9_\-]{6,}|AIza[0-9A-Za-z_\-]{10,})/g;

export function sanitizeDetail(text: string | undefined): string | undefined {
  if (!text) return undefined;
  return text.replace(KEY_PATTERN, "[redacted]").replace(/\s+/g, " ").trim().slice(0, 240) || undefined;
}

/** Converts a non-2xx provider HTTP response into a normalised ProviderError. */
export async function errorFromResponse(provider: ProviderId, res: Response): Promise<ProviderError> {
  let raw = "";
  try {
    raw = await res.text();
  } catch {
    /* ignore */
  }
  let message = raw;
  let type = "";
  try {
    const parsed = JSON.parse(raw);
    const err = Array.isArray(parsed) ? parsed[0]?.error : parsed?.error;
    message = err?.message ?? parsed?.message ?? raw;
    type = String(err?.type ?? err?.code ?? err?.status ?? "");
    const details = JSON.stringify(err?.details ?? "");
    if (details.includes("API_KEY_INVALID")) type = "API_KEY_INVALID";
  } catch {
    /* not JSON */
  }
  return new ProviderError(provider, classify(res.status, `${type} ${message}`), res.status, sanitizeDetail(message));
}

export function classify(status: number, text: string): ProviderErrorCode {
  const t = text.toLowerCase();
  if (t.includes("api_key_invalid") || t.includes("invalid api key") || t.includes("invalid x-api-key") || t.includes("incorrect api key")) {
    return "invalid_key";
  }
  if (t.includes("context_length") || t.includes("context length") || t.includes("too long") || t.includes("maximum context") || t.includes("token count")) {
    return "context_too_long";
  }
  if (t.includes("insufficient_quota") || t.includes("credit balance") || t.includes("billing") || t.includes("quota")) {
    return "quota_exceeded";
  }
  if (status === 401) return "invalid_key";
  if (status === 403) return "permission_denied";
  if (status === 404) return "model_not_found";
  if (status === 408) return "timeout";
  if (status === 413) return "context_too_long";
  if (status === 429) return "rate_limited";
  if (status === 400 || status === 422) return "bad_request";
  if (status >= 500) return "provider_unavailable";
  return "unknown";
}

export function wrapFetchError(provider: ProviderId, err: unknown): unknown {
  if (err instanceof ProviderError) return err;
  if (err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError")) return err;
  return new ProviderError(provider, "network", undefined, sanitizeDetail(err instanceof Error ? err.message : undefined));
}
