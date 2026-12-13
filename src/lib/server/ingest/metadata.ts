import type { Block } from "./extract";

export interface DocumentMetadata {
  title?: string;
  author?: string;
  pages?: number;
  sheets?: string[];
  rows?: number;
  columns?: unknown;
  words: number;
  headings: string[];
  detected: { prices: number; dates: number; emails: number; phones: number; urls: number };
  language: "en" | "unknown";
}

const COMMON_EN = /\b(the|and|for|with|you|are|our|this|that|from|have|will|your|not|all|can)\b/gi;

/** Lightweight metadata derived from extracted text: outline, size and kinds of facts present. */
export function deriveMetadata(blocks: Block[], extractorMeta: Record<string, unknown>): DocumentMetadata {
  const text = blocks.map((b) => b.text).join("\n");
  const words = (text.match(/\S+/g) ?? []).length;
  const headings = blocks.filter((b) => b.kind === "heading").map((b) => b.text).slice(0, 60);
  const count = (re: RegExp) => (text.match(re) ?? []).length;
  const sample = text.slice(0, 20_000);
  const enHits = (sample.match(COMMON_EN) ?? []).length;
  const sampleWords = (sample.match(/\S+/g) ?? []).length || 1;
  const firstHeading = blocks.find((b) => b.kind === "heading")?.text;
  return {
    ...(extractorMeta as object),
    title: (extractorMeta.title as string | undefined) ?? firstHeading?.slice(0, 200),
    words,
    headings,
    detected: {
      prices: count(/(?:[$€£₹¥]\s?\d[\d,]*(?:\.\d{1,2})?|\b\d[\d,]*(?:\.\d{2})\s?(?:USD|EUR|GBP|INR)\b)/g),
      dates: count(/\b(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{2}-\d{2}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d{1,2}(?:, \d{4})?)\b/g),
      emails: count(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g),
      phones: count(/(?:\+\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g),
      urls: count(/\bhttps?:\/\/[^\s)]+/g),
    },
    language: enHits / sampleWords > 0.04 ? "en" : "unknown",
  };
}
