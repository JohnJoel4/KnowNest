export type ProviderId = "openai" | "anthropic" | "gemini" | "mock";

export const REAL_PROVIDERS = ["openai", "anthropic", "gemini"] as const;

export interface ModelInfo {
  id: string;
  label: string;
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface ChatRequest {
  apiKey: string;
  model: string;
  system?: string;
  messages: ChatTurn[];
  temperature?: number | null;
  maxOutputTokens?: number;
  signal?: AbortSignal;
}

export type StreamEvent =
  | { type: "delta"; text: string }
  | { type: "usage"; inputTokens?: number; outputTokens?: number };

export interface ProviderAdapter {
  id: ProviderId;
  name: string;
  /** Lists models available to this key. Throws ProviderError("invalid_key") when the key is rejected. */
  listModels(apiKey: string, signal?: AbortSignal): Promise<ModelInfo[]>;
  streamChat(req: ChatRequest): AsyncGenerator<StreamEvent>;
}

export type ProviderErrorCode =
  | "invalid_key"
  | "permission_denied"
  | "rate_limited"
  | "quota_exceeded"
  | "model_not_found"
  | "context_too_long"
  | "content_filtered"
  | "bad_request"
  | "provider_unavailable"
  | "network"
  | "timeout"
  | "unknown";

const FRIENDLY: Record<ProviderErrorCode, string> = {
  invalid_key: "The API key was rejected. Check that it is correct and still active.",
  permission_denied: "This API key does not have permission to use the selected model.",
  rate_limited: "The provider is rate limiting requests for this key. Wait a moment and retry.",
  quota_exceeded: "This API key has run out of credit or quota. Check billing with the provider.",
  model_not_found: "The selected model is not available for this API key.",
  context_too_long: "The conversation is too long for this model. Start a new chat or choose a model with a larger context window.",
  content_filtered: "The provider blocked this response under its safety policy.",
  bad_request: "The provider rejected the request.",
  provider_unavailable: "The provider is temporarily unavailable. Please retry shortly.",
  network: "Could not reach the provider. Check your connection and retry.",
  timeout: "The provider took too long to respond.",
  unknown: "The provider returned an unexpected error.",
};

export class ProviderError extends Error {
  constructor(
    public provider: ProviderId,
    public code: ProviderErrorCode,
    public status?: number,
    /** Sanitised detail from the provider, safe to show to the key owner. */
    public detail?: string,
  ) {
    super(FRIENDLY[code]);
  }

  get userMessage(): string {
    return this.detail ? `${FRIENDLY[this.code]} (${this.detail})` : FRIENDLY[this.code];
  }

  get retryable(): boolean {
    return ["rate_limited", "provider_unavailable", "network", "timeout", "unknown"].includes(this.code);
  }
}
