import { errorFromResponse, wrapFetchError } from "./errors";
import { ProviderError, type ProviderId } from "./types";

/** Every stored vector has this many dimensions, whichever provider produced it. */
export const EMBEDDING_DIM = 1536;

export type EmbeddingTask = "document" | "query";

export interface EmbeddingResult {
  vectors: number[][];
  inputTokens?: number;
}

export interface EmbeddingAdapter {
  provider: ProviderId;
  model: string;
  label: string;
  /** Largest number of texts sent in one request. */
  batchSize: number;
  embed(apiKey: string, texts: string[], task: EmbeddingTask, signal?: AbortSignal): Promise<EmbeddingResult>;
}

export function normalize(v: number[]): number[] {
  let norm = 0;
  for (const x of v) norm += x * x;
  norm = Math.sqrt(norm);
  return norm > 0 ? v.map((x) => x / norm) : v;
}

/** Inputs are capped well under every provider's per-text token limit. */
const MAX_INPUT_CHARS = 8000;
const clip = (t: string) => (t.length > MAX_INPUT_CHARS ? t.slice(0, MAX_INPUT_CHARS) : t);

const openaiEmbeddings: EmbeddingAdapter = {
  provider: "openai",
  model: "text-embedding-3-small",
  label: "OpenAI text-embedding-3-small",
  batchSize: 96,
  async embed(apiKey, texts, _task, signal) {
    let res: Response;
    try {
      res = await fetch("https://api.openai.com/v1/embeddings", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: this.model, input: texts.map(clip), dimensions: EMBEDDING_DIM }),
        signal,
      });
    } catch (err) {
      throw wrapFetchError("openai", err);
    }
    if (!res.ok) throw await errorFromResponse("openai", res);
    const body = (await res.json()) as { data?: { index: number; embedding: number[] }[]; usage?: { prompt_tokens?: number } };
    const data = [...(body.data ?? [])].sort((a, b) => a.index - b.index);
    if (data.length !== texts.length) throw new ProviderError("openai", "unknown", undefined, "Embedding count mismatch");
    return { vectors: data.map((d) => normalize(d.embedding)), inputTokens: body.usage?.prompt_tokens };
  },
};

const geminiEmbeddings: EmbeddingAdapter = {
  provider: "gemini",
  model: "gemini-embedding-001",
  label: "Google gemini-embedding-001",
  batchSize: 90,
  async embed(apiKey, texts, task, signal) {
    const model = `models/${this.model}`;
    let res: Response;
    try {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/${model}:batchEmbedContents`, {
        method: "POST",
        headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          requests: texts.map((text) => ({
            model,
            content: { parts: [{ text: clip(text) }] },
            embedContentConfig: {
              taskType: task === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT",
              outputDimensionality: EMBEDDING_DIM,
            },
          })),
        }),
        signal,
      });
    } catch (err) {
      throw wrapFetchError("gemini", err);
    }
    if (!res.ok) throw await errorFromResponse("gemini", res);
    const body = (await res.json()) as { embeddings?: { values: number[] }[]; usageMetadata?: { promptTokenCount?: number } };
    const list = body.embeddings ?? [];
    if (list.length !== texts.length) throw new ProviderError("gemini", "unknown", undefined, "Embedding count mismatch");
    // Truncated (lower dimensional) Gemini vectors are not unit length; normalise for cosine search.
    return { vectors: list.map((e) => normalize(e.values.slice(0, EMBEDDING_DIM))), inputTokens: body.usageMetadata?.promptTokenCount };
  },
};

/** Stable 32-bit FNV-1a hash. */
function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Deterministic offline embedder for automated tests: hashed bag of word
 * stems and character trigrams. Only available when ENABLE_MOCK_PROVIDER=1.
 */
const STOPWORDS = new Set("a an and are as at be by can do does for from has have how i in is it of on or our the this to was we what when where which who why will with you your".split(" "));

export function hashEmbedding(text: string): number[] {
  const v = new Array<number>(EMBEDDING_DIM).fill(0);
  const words = (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => !STOPWORDS.has(w));
  for (const w of words) {
    const stem = w.length > 4 ? w.replace(/(ing|ed|es|s)$/, "") : w;
    v[fnv(`w:${stem}`) % EMBEDDING_DIM] += 1;
    for (let i = 0; i + 3 <= stem.length; i++) v[fnv(`t:${stem.slice(i, i + 3)}`) % EMBEDDING_DIM] += 0.3;
  }
  return normalize(v);
}

const mockEmbeddings: EmbeddingAdapter = {
  provider: "mock",
  model: "mock-embed",
  label: "Mock embeddings (testing)",
  batchSize: 64,
  async embed(apiKey, texts) {
    if (!apiKey.startsWith("mock-")) throw new ProviderError("mock", "invalid_key", 401);
    if (texts.some((t) => t.includes("[[embed-fail]]"))) throw new ProviderError("mock", "provider_unavailable", 503, "simulated outage");
    return { vectors: texts.map(hashEmbedding), inputTokens: texts.reduce((n, t) => n + Math.ceil(t.length / 4), 0) };
  },
};

const ADAPTERS: Partial<Record<ProviderId, EmbeddingAdapter>> = {
  openai: openaiEmbeddings,
  gemini: geminiEmbeddings,
  mock: mockEmbeddings,
};

/** Providers that offer an embeddings API. Anthropic does not, so it can answer but not index. */
export function embeddingProviders(): ProviderId[] {
  const list: ProviderId[] = ["openai", "gemini"];
  if (process.env.ENABLE_MOCK_PROVIDER === "1") list.push("mock");
  return list;
}

export function getEmbeddingAdapter(provider: string | null | undefined): EmbeddingAdapter | null {
  if (!provider || !(embeddingProviders() as string[]).includes(provider)) return null;
  return ADAPTERS[provider as ProviderId] ?? null;
}

/** Splits a list into batches and embeds them in order. */
export async function embedAll(
  adapter: EmbeddingAdapter,
  apiKey: string,
  texts: string[],
  task: EmbeddingTask,
  onBatch?: (done: number, total: number) => Promise<void> | void,
  signal?: AbortSignal,
): Promise<EmbeddingResult> {
  const vectors: number[][] = [];
  let tokens = 0;
  for (let i = 0; i < texts.length; i += adapter.batchSize) {
    const batch = texts.slice(i, i + adapter.batchSize);
    let attempt = 0;
    while (true) {
      try {
        const r = await adapter.embed(apiKey, batch, task, signal);
        vectors.push(...r.vectors);
        tokens += r.inputTokens ?? 0;
        break;
      } catch (err) {
        attempt++;
        if (!(err instanceof ProviderError) || !err.retryable || attempt >= 3) throw err;
        await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
      }
    }
    await onBatch?.(Math.min(i + adapter.batchSize, texts.length), texts.length);
  }
  return { vectors, inputTokens: tokens || undefined };
}
