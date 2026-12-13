import { errorFromResponse, wrapFetchError } from "./errors";
import { parseSse } from "./sse";
import { ProviderError, type ChatRequest, type ModelInfo, type ProviderAdapter, type StreamEvent } from "./types";

const BASE = "https://api.openai.com/v1";

const EXCLUDE = /(audio|realtime|transcribe|tts|image|dall-e|whisper|embedding|moderation|search|instruct|codex|computer|davinci|babbage|-sora)/i;

/** Reasoning-family models reject non-default temperatures; omitting it is always accepted. */
function supportsTemperature(model: string): boolean {
  return !/^(o\d|gpt-5|gpt-6)/i.test(model);
}

export function openAiModelFilter(id: string): boolean {
  return /^(gpt-|o\d|chatgpt-)/i.test(id) && !EXCLUDE.test(id);
}

export const openai: ProviderAdapter = {
  id: "openai",
  name: "OpenAI",

  async listModels(apiKey, signal): Promise<ModelInfo[]> {
    let res: Response;
    try {
      res = await fetch(`${BASE}/models`, { headers: { Authorization: `Bearer ${apiKey}` }, signal });
    } catch (err) {
      throw wrapFetchError("openai", err);
    }
    if (!res.ok) throw await errorFromResponse("openai", res);
    const body = (await res.json()) as { data?: { id: string }[] };
    return (body.data ?? [])
      .map((m) => m.id)
      .filter(openAiModelFilter)
      .sort((a, b) => b.localeCompare(a))
      .map((id) => ({ id, label: id }));
  },

  async *streamChat(req: ChatRequest): AsyncGenerator<StreamEvent> {
    const messages = [
      ...(req.system ? [{ role: "system", content: req.system }] : []),
      ...req.messages.map((m) => ({ role: m.role, content: m.content })),
    ];
    const body: Record<string, unknown> = {
      model: req.model,
      messages,
      stream: true,
      stream_options: { include_usage: true },
    };
    if (req.temperature != null && supportsTemperature(req.model)) body.temperature = req.temperature;
    if (req.maxOutputTokens) body.max_completion_tokens = req.maxOutputTokens;

    let res: Response;
    try {
      res = await fetch(`${BASE}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${req.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: req.signal,
      });
    } catch (err) {
      throw wrapFetchError("openai", err);
    }
    if (!res.ok || !res.body) throw await errorFromResponse("openai", res);

    for await (const evt of parseSse(res.body, req.signal)) {
      if (evt.data === "[DONE]") break;
      let chunk: {
        choices?: { delta?: { content?: string | null; refusal?: string | null }; finish_reason?: string | null }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
        error?: { message?: string };
      };
      try {
        chunk = JSON.parse(evt.data);
      } catch {
        continue;
      }
      if (chunk.error) throw new ProviderError("openai", "unknown", undefined, chunk.error.message?.slice(0, 240));
      const choice = chunk.choices?.[0];
      const text = choice?.delta?.content ?? choice?.delta?.refusal;
      if (text) yield { type: "delta", text };
      if (choice?.finish_reason === "content_filter") throw new ProviderError("openai", "content_filtered");
      if (chunk.usage) {
        yield { type: "usage", inputTokens: chunk.usage.prompt_tokens, outputTokens: chunk.usage.completion_tokens };
      }
    }
  },
};
