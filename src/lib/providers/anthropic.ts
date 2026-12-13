import { errorFromResponse, sanitizeDetail, wrapFetchError, classify } from "./errors";
import { parseSse } from "./sse";
import { ProviderError, type ChatRequest, type ModelInfo, type ProviderAdapter, type StreamEvent } from "./types";

const BASE = "https://api.anthropic.com/v1";
const VERSION = "2023-06-01";

function headers(apiKey: string): Record<string, string> {
  return { "x-api-key": apiKey, "anthropic-version": VERSION, "content-type": "application/json" };
}

export const anthropic: ProviderAdapter = {
  id: "anthropic",
  name: "Anthropic",

  async listModels(apiKey, signal): Promise<ModelInfo[]> {
    const models: ModelInfo[] = [];
    let after: string | undefined;
    for (let page = 0; page < 5; page++) {
      const url = new URL(`${BASE}/models`);
      url.searchParams.set("limit", "100");
      if (after) url.searchParams.set("after_id", after);
      let res: Response;
      try {
        res = await fetch(url, { headers: headers(apiKey), signal });
      } catch (err) {
        throw wrapFetchError("anthropic", err);
      }
      if (!res.ok) throw await errorFromResponse("anthropic", res);
      const body = (await res.json()) as { data?: { id: string; display_name?: string }[]; has_more?: boolean; last_id?: string };
      for (const m of body.data ?? []) models.push({ id: m.id, label: m.display_name || m.id });
      if (!body.has_more || !body.last_id) break;
      after = body.last_id;
    }
    return models;
  },

  async *streamChat(req: ChatRequest): AsyncGenerator<StreamEvent> {
    const body: Record<string, unknown> = {
      model: req.model,
      max_tokens: req.maxOutputTokens ?? 8192,
      messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
      stream: true,
    };
    if (req.system) body.system = req.system;
    if (req.temperature != null) body.temperature = Math.min(1, req.temperature);

    let res: Response;
    try {
      res = await fetch(`${BASE}/messages`, { method: "POST", headers: headers(req.apiKey), body: JSON.stringify(body), signal: req.signal });
    } catch (err) {
      throw wrapFetchError("anthropic", err);
    }
    if (!res.ok || !res.body) throw await errorFromResponse("anthropic", res);

    let inputTokens: number | undefined;
    for await (const evt of parseSse(res.body, req.signal)) {
      let data: {
        type?: string;
        message?: { usage?: { input_tokens?: number } };
        delta?: { type?: string; text?: string; stop_reason?: string };
        usage?: { output_tokens?: number; input_tokens?: number };
        error?: { type?: string; message?: string };
      };
      try {
        data = JSON.parse(evt.data);
      } catch {
        continue;
      }
      switch (data.type) {
        case "message_start":
          inputTokens = data.message?.usage?.input_tokens;
          break;
        case "content_block_delta":
          if (data.delta?.type === "text_delta" && data.delta.text) yield { type: "delta", text: data.delta.text };
          break;
        case "message_delta":
          if (data.delta?.stop_reason === "refusal") throw new ProviderError("anthropic", "content_filtered");
          if (data.usage) yield { type: "usage", inputTokens: data.usage.input_tokens ?? inputTokens, outputTokens: data.usage.output_tokens };
          break;
        case "error": {
          const status = data.error?.type === "overloaded_error" ? 529 : data.error?.type === "rate_limit_error" ? 429 : 500;
          throw new ProviderError("anthropic", classify(status, `${data.error?.type} ${data.error?.message}`), status, sanitizeDetail(data.error?.message));
        }
      }
    }
  },
};
