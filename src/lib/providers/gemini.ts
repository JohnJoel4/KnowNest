import { errorFromResponse, wrapFetchError } from "./errors";
import { parseSse } from "./sse";
import { ProviderError, type ChatRequest, type ModelInfo, type ProviderAdapter, type StreamEvent } from "./types";

const BASE = "https://generativelanguage.googleapis.com/v1beta";
const EXCLUDE = /(embedding|aqa|imagen|image|tts|audio|live|veo|learnlm|robotics|computer-use)/i;

/** The key is sent in a header, never in the URL, so it cannot leak into access logs. */
function headers(apiKey: string): Record<string, string> {
  return { "x-goog-api-key": apiKey, "Content-Type": "application/json" };
}

export function geminiModelFilter(m: { name: string; supportedGenerationMethods?: string[] }): boolean {
  return (m.supportedGenerationMethods ?? []).includes("generateContent") && /gemini/i.test(m.name) && !EXCLUDE.test(m.name);
}

export const gemini: ProviderAdapter = {
  id: "gemini",
  name: "Google Gemini",

  async listModels(apiKey, signal): Promise<ModelInfo[]> {
    const models: ModelInfo[] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < 5; page++) {
      const url = new URL(`${BASE}/models`);
      url.searchParams.set("pageSize", "1000");
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      let res: Response;
      try {
        res = await fetch(url, { headers: headers(apiKey), signal });
      } catch (err) {
        throw wrapFetchError("gemini", err);
      }
      if (!res.ok) throw await errorFromResponse("gemini", res);
      const body = (await res.json()) as {
        models?: { name: string; displayName?: string; supportedGenerationMethods?: string[] }[];
        nextPageToken?: string;
      };
      for (const m of body.models ?? []) {
        if (geminiModelFilter(m)) models.push({ id: m.name.replace(/^models\//, ""), label: m.displayName || m.name });
      }
      if (!body.nextPageToken) break;
      pageToken = body.nextPageToken;
    }
    return models;
  },

  async *streamChat(req: ChatRequest): AsyncGenerator<StreamEvent> {
    if (!/^[A-Za-z0-9._-]+$/.test(req.model)) throw new ProviderError("gemini", "model_not_found");
    const body: Record<string, unknown> = {
      contents: req.messages.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
    };
    if (req.system) body.systemInstruction = { parts: [{ text: req.system }] };
    const generationConfig: Record<string, unknown> = {};
    if (req.temperature != null) generationConfig.temperature = req.temperature;
    if (req.maxOutputTokens) generationConfig.maxOutputTokens = req.maxOutputTokens;
    if (Object.keys(generationConfig).length) body.generationConfig = generationConfig;

    let res: Response;
    try {
      res = await fetch(`${BASE}/models/${req.model}:streamGenerateContent?alt=sse`, {
        method: "POST",
        headers: headers(req.apiKey),
        body: JSON.stringify(body),
        signal: req.signal,
      });
    } catch (err) {
      throw wrapFetchError("gemini", err);
    }
    if (!res.ok || !res.body) throw await errorFromResponse("gemini", res);

    let usage: { inputTokens?: number; outputTokens?: number } | undefined;
    for await (const evt of parseSse(res.body, req.signal)) {
      let chunk: {
        candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
        promptFeedback?: { blockReason?: string };
        error?: { message?: string; code?: number };
      };
      try {
        chunk = JSON.parse(evt.data);
      } catch {
        continue;
      }
      if (chunk.error) throw new ProviderError("gemini", "unknown", chunk.error.code, chunk.error.message?.slice(0, 240));
      if (chunk.promptFeedback?.blockReason) throw new ProviderError("gemini", "content_filtered");
      const candidate = chunk.candidates?.[0];
      for (const part of candidate?.content?.parts ?? []) {
        if (part.text && !part.thought) yield { type: "delta", text: part.text };
      }
      if (candidate?.finishReason && ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION"].includes(candidate.finishReason)) {
        throw new ProviderError("gemini", "content_filtered");
      }
      if (chunk.usageMetadata) {
        usage = {
          inputTokens: chunk.usageMetadata.promptTokenCount,
          outputTokens: (chunk.usageMetadata.candidatesTokenCount ?? 0) + (chunk.usageMetadata.thoughtsTokenCount ?? 0),
        };
      }
    }
    if (usage) yield { type: "usage", ...usage };
  },
};
