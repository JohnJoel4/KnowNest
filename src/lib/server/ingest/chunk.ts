import type { Block } from "./extract";

/* ------------------------------------------------------------------ */
/* Cleaning and normalisation                                          */
/* ------------------------------------------------------------------ */

/** Unicode normalisation, control-character removal, de-hyphenation and whitespace tidying. */
export function cleanText(text: string): string {
  return (
    text
      .normalize("NFKC")
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​-‍⁠﻿]/g, "")
      .replace(/\r\n?/g, "\n")
      .replace(/­/g, "")
      .replace(/([A-Za-z])-\n([a-z])/g, "$1$2")
      .replace(/[ \t ]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

/**
 * Removes running headers and footers: short lines that repeat on more than
 * half of the pages of a multi-page document (page numbers included).
 */
export function stripRepeatedLines(blocks: Block[]): Block[] {
  const pages = new Set(blocks.map((b) => b.page).filter((p): p is number => p != null));
  if (pages.size < 3) return blocks;
  const seen = new Map<string, Set<number>>();
  // Exact repeats only, except page-number lines ("Page 3 of 10", "- 4 -"), which differ per page.
  const key = (l: string) => {
    const t = l.trim().toLowerCase();
    return /^[-–—\s]*(page|p\.|pg\.?)?\s*\d{1,4}(\s*(of|\/)\s*\d{1,4})?[-–—\s]*$/.test(t) ? "#page-number" : t;
  };
  for (const b of blocks) {
    if (b.page == null) continue;
    for (const line of b.text.split("\n")) {
      if (line.trim().length === 0 || line.length > 120) continue;
      const k = key(line);
      if (!seen.has(k)) seen.set(k, new Set());
      seen.get(k)!.add(b.page);
    }
  }
  const repeated = new Set([...seen].filter(([k, p]) => p.size > pages.size / 2 && k.length > 0).map(([k]) => k));
  if (!repeated.size) return blocks;
  return blocks
    .map((b) => ({ ...b, text: b.text.split("\n").filter((l) => !repeated.has(key(l))).join("\n").trim() }))
    .filter((b) => b.text.length > 0);
}

export function cleanBlocks(blocks: Block[]): Block[] {
  return stripRepeatedLines(blocks.map((b) => ({ ...b, text: cleanText(b.text) })).filter((b) => b.text.length > 0));
}

/* ------------------------------------------------------------------ */
/* Chunking                                                            */
/* ------------------------------------------------------------------ */

export interface Chunk {
  ord: number;
  content: string;
  heading: string;
  pageFrom: number | null;
  pageTo: number | null;
  charStart: number;
  tokenCount: number;
}

export interface ChunkOptions {
  /** Preferred chunk size in characters (about 4 characters per token). */
  target: number;
  /** Hard upper bound for a chunk. */
  max: number;
  /** Characters of trailing context repeated at the start of the next chunk. */
  overlap: number;
}

export const DEFAULT_CHUNKING: ChunkOptions = { target: 1400, max: 2000, overlap: 200 };

export const estimateTokens = (s: string) => Math.ceil(s.length / 4);

/** Splits an oversized paragraph at sentence boundaries, then at spaces. */
export function splitLong(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const sentences = text.match(/[^.!?\n]+(?:[.!?]+["')\]]*|\n|$)\s*/g) ?? [text];
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if (s.length > max) {
      if (cur) out.push(cur.trim());
      cur = "";
      for (let i = 0; i < s.length; i += max) {
        let end = Math.min(s.length, i + max);
        if (end < s.length) {
          const space = s.lastIndexOf(" ", end);
          if (space > i + max / 2) end = space;
        }
        out.push(s.slice(i, end).trim());
        i = end - max;
      }
      continue;
    }
    if ((cur + s).length > max && cur) {
      out.push(cur.trim());
      cur = "";
    }
    cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
}

function tail(text: string, n: number): string {
  if (n <= 0 || text.length <= n) return n <= 0 ? "" : text;
  const slice = text.slice(-n);
  const boundary = slice.search(/[.!?]\s|\n/);
  return (boundary >= 0 && boundary < n - 40 ? slice.slice(boundary + 1) : slice.slice(slice.indexOf(" ") + 1)).trim();
}

/**
 * Structure-aware chunking. Blocks are packed into chunks of about `target`
 * characters without splitting paragraphs or table rows when possible. A new
 * top-level section starts a new chunk, every chunk records the heading path
 * it belongs to and its page range, and neighbouring prose chunks share a
 * short overlap so sentences cut at a boundary stay retrievable.
 */
export function chunkBlocks(blocks: Block[], opts: ChunkOptions = DEFAULT_CHUNKING): Chunk[] {
  const chunks: Chunk[] = [];
  const headings: string[] = [];
  let parts: string[] = [];
  let size = 0;
  let fresh = true; // true while the current chunk holds only carried-over overlap
  let pageFrom: number | null = null;
  let pageTo: number | null = null;
  let heading = "";
  let offset = 0;
  let chunkStart = 0;
  let lastWasRow = false;

  const emit = (withOverlap: boolean) => {
    const content = parts.join("\n\n").trim();
    if (content && !fresh) {
      chunks.push({ ord: chunks.length, content, heading, pageFrom, pageTo, charStart: chunkStart, tokenCount: estimateTokens(content) });
    }
    const carry = withOverlap && !lastWasRow && content ? tail(content, opts.overlap) : "";
    parts = carry ? [carry] : [];
    size = carry.length;
    pageFrom = carry ? pageTo : null;
    chunkStart = offset;
    fresh = true;
  };

  for (const b of blocks) {
    if (b.kind === "heading") {
      const level = Math.min(Math.max(b.level ?? 2, 1), 6);
      headings.length = level - 1;
      headings[level - 1] = b.text.slice(0, 160);
      // A new section starts a fresh chunk unless the current one is still small.
      if (!fresh && size > opts.target * 0.35) emit(false);
      if (fresh) heading = headings.filter(Boolean).join(" › ");
      offset += b.text.length + 2;
      continue;
    }
    for (const piece of splitLong(b.text, opts.max)) {
      if (!fresh && size + piece.length > opts.target) emit(true);
      if (fresh) {
        heading = headings.filter(Boolean).join(" › ");
        fresh = false;
      }
      parts.push(piece);
      size += piece.length + 2;
      if (b.page != null) {
        pageFrom ??= b.page;
        pageTo = b.page;
      }
      offset += piece.length + 2;
      lastWasRow = b.kind === "row";
    }
  }
  emit(false);
  return chunks;
}

/** Renders blocks as readable text for the document preview. */
export function blocksToText(blocks: Block[]): string {
  const out: string[] = [];
  let page: number | undefined;
  for (const b of blocks) {
    if (b.page != null && b.page !== page) {
      page = b.page;
      out.push(`--- Page ${page} ---`);
    }
    out.push(b.kind === "heading" ? `${"#".repeat(Math.min(b.level ?? 2, 6))} ${b.text}` : b.text);
  }
  return out.join("\n\n");
}

/** The text that is embedded: document title and section heading give every chunk its context. */
export function embeddingInput(title: string, chunk: { heading: string; content: string }): string {
  return [title, chunk.heading, chunk.content].filter(Boolean).join("\n");
}
