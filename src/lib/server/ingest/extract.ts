import { strFromU8, unzipSync } from "fflate";
import Papa from "papaparse";
import type { FileType } from "./validate";

/** A structural unit of a document. The chunker keeps headings with the text below them. */
export interface Block {
  kind: "heading" | "text" | "row";
  text: string;
  level?: number;
  page?: number;
}

export interface Extracted {
  blocks: Block[];
  meta: Record<string, unknown>;
  warnings: string[];
}

const MAX_PDF_PAGES = 600;
const MAX_ROWS = 20_000;
const MAX_TEXT_CHARS = 3_000_000;

export class ExtractionError extends Error {}

/* ------------------------------------------------------------------ */
/* Plain text and Markdown                                             */
/* ------------------------------------------------------------------ */

export function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Splits Markdown or plain text into heading and paragraph blocks. */
export function textToBlocks(text: string, markdown: boolean, page?: number): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let inFence = false;
  const flush = () => {
    const t = para.join("\n").trim();
    if (t) blocks.push({ kind: "text", text: t, page });
    para = [];
  };
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      para.push(line);
      continue;
    }
    if (inFence) {
      para.push(line);
      continue;
    }
    const h = markdown ? /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line) : null;
    if (h) {
      flush();
      blocks.push({ kind: "heading", level: h[1].length, text: h[2].trim(), page });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    // Plain text: a short line in capitals or ending with a colon reads as a heading.
    if (!markdown && para.length === 0 && line.length < 70 && (/^[A-Z0-9][A-Z0-9 &/'(),.-]{2,}$/.test(line.trim()) || /^[A-Z][^.!?]{2,60}:$/.test(line.trim()))) {
      blocks.push({ kind: "heading", level: 2, text: line.trim().replace(/:$/, ""), page });
      continue;
    }
    para.push(line);
  }
  flush();
  return blocks;
}

/* ------------------------------------------------------------------ */
/* HTML (and DOCX, which mammoth converts to HTML)                     */
/* ------------------------------------------------------------------ */

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/**
 * Converts HTML into blocks without executing or rendering it: scripts, styles
 * and comments are dropped, headings become heading blocks, list items become
 * bullet lines and table rows become "cell | cell" lines.
 */
export function htmlToBlocks(html: string): Block[] {
  let s = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template|svg|head)\b[\s\S]*?<\/\1\s*>/gi, " ");
  s = s.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi, (_m, lvl, inner) => `\n\n\u0001${lvl}${inner.replace(/<[^>]+>/g, " ")}\n\n`);
  s = s
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<\/(td|th)\s*>/gi, " | ")
    .replace(/<\/tr\s*>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|article|ul|ol|table|blockquote|pre|header|footer|main|nav)\s*>/gi, "\n\n")
    .replace(/<[^>]+>/g, " ");
  const text = decodeEntities(s);
  const blocks: Block[] = [];
  for (const part of text.split(/\n{2,}/)) {
    const lines = part
      .split("\n")
      .map((l) => l.replace(/[ \t]+/g, " ").replace(/\s*\|\s*$/, "").trim())
      .filter(Boolean);
    if (!lines.length) continue;
    const joined = lines.join("\n");
    const h = /^\u0001([1-6])\s*([\s\S]*)$/.exec(joined);
    if (h) {
      const t = h[2].replace(/\s+/g, " ").trim();
      if (t) blocks.push({ kind: "heading", level: Number(h[1]), text: t });
    } else {
      blocks.push({ kind: "text", text: joined });
    }
  }
  return blocks;
}

/* ------------------------------------------------------------------ */
/* Spreadsheets: CSV, TSV and XLSX                                     */
/* ------------------------------------------------------------------ */

/**
 * Tables become one "row" block per record, written as "Header: value"
 * pairs, so each chunk is self-describing (a price row still names its
 * product and column headers after it is split from the rest of the sheet).
 */
export function rowsToBlocks(rows: string[][], sheet?: string): { blocks: Block[]; rowCount: number; columns: string[] } {
  const clean = rows.map((r) => r.map((c) => String(c ?? "").replace(/\s+/g, " ").trim())).filter((r) => r.some(Boolean));
  if (!clean.length) return { blocks: [], rowCount: 0, columns: [] };
  const header = clean[0];
  const hasHeader = header.every((h) => h && !/^-?\d+([.,]\d+)?$/.test(h)) && new Set(header).size === header.length;
  const columns = hasHeader ? header : header.map((_, i) => `Column ${i + 1}`);
  const body = hasHeader ? clean.slice(1) : clean;
  const blocks: Block[] = [];
  if (sheet) blocks.push({ kind: "heading", level: 2, text: sheet });
  for (const row of body.slice(0, MAX_ROWS)) {
    const pairs = row.map((v, i) => (v ? `${columns[i] ?? `Column ${i + 1}`}: ${v}` : "")).filter(Boolean);
    if (pairs.length) blocks.push({ kind: "row", text: pairs.join(" | ") });
  }
  return { blocks, rowCount: body.length, columns };
}

function colIndex(ref: string): number {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? "A";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Minimal XLSX reader: shared strings, inline strings and cached values for every visible sheet. */
export function readXlsx(bytes: Uint8Array): { name: string; rows: string[][] }[] {
  const files = unzipSync(bytes, {
    filter: (f) => f.name === "xl/workbook.xml" || f.name === "xl/sharedStrings.xml" || f.name === "xl/_rels/workbook.xml.rels" || /^xl\/worksheets\/sheet\d+\.xml$/.test(f.name),
  });
  const read = (n: string) => (files[n] ? strFromU8(files[n]) : "");
  const shared: string[] = [];
  for (const si of read("xl/sharedStrings.xml").match(/<si>[\s\S]*?<\/si>/g) ?? []) {
    shared.push(decodeEntities((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) ?? []).map((t) => t.replace(/<[^>]+>/g, "")).join("")));
  }
  const rels: Record<string, string> = {};
  for (const m of read("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /Id="([^"]+)"/.exec(m[0])?.[1];
    const target = /Target="([^"]+)"/.exec(m[0])?.[1];
    if (id && target) rels[id] = target.replace(/^\/?xl\//, "").replace(/^\//, "");
  }
  const sheets: { name: string; rows: string[][] }[] = [];
  for (const m of read("xl/workbook.xml").matchAll(/<sheet\b[^>]*>/g)) {
    if (/state="(hidden|veryHidden)"/.test(m[0])) continue;
    const name = decodeEntities(/name="([^"]*)"/.exec(m[0])?.[1] ?? "Sheet");
    const rid = /r:id="([^"]+)"/.exec(m[0])?.[1];
    const path = rid && rels[rid] ? `xl/${rels[rid]}` : `xl/worksheets/sheet${sheets.length + 1}.xml`;
    const xml = read(path);
    const rows: string[][] = [];
    for (const rowXml of xml.match(/<row\b[\s\S]*?<\/row>/g) ?? []) {
      const row: string[] = [];
      for (const c of rowXml.match(/<c\b[^>]*(?:\/>|>[\s\S]*?<\/c>)/g) ?? []) {
        const ref = /r="([A-Z]+)\d+"/.exec(c)?.[1];
        const t = /\bt="([^"]+)"/.exec(c)?.[1];
        const v = /<v>([\s\S]*?)<\/v>/.exec(c)?.[1];
        let value = "";
        if (t === "s" && v != null) value = shared[Number(v)] ?? "";
        else if (t === "inlineStr") value = decodeEntities((c.match(/<t[^>]*>([\s\S]*?)<\/t>/g) ?? []).map((x) => x.replace(/<[^>]+>/g, "")).join(""));
        else if (t === "b") value = v === "1" ? "TRUE" : "FALSE";
        else if (v != null) value = decodeEntities(v);
        row[ref ? colIndex(ref) : row.length] = value;
      }
      rows.push(Array.from(row, (x) => x ?? ""));
      if (rows.length > MAX_ROWS) break;
    }
    sheets.push({ name, rows });
  }
  return sheets;
}

/* ------------------------------------------------------------------ */
/* Dispatcher                                                          */
/* ------------------------------------------------------------------ */

function capText(blocks: Block[], warnings: string[]): Block[] {
  let total = 0;
  const out: Block[] = [];
  for (const b of blocks) {
    total += b.text.length;
    if (total > MAX_TEXT_CHARS) {
      warnings.push("The document is very long; only the first 3 million characters were indexed.");
      break;
    }
    out.push(b);
  }
  return out;
}

export async function extract(type: FileType, bytes: Uint8Array): Promise<Extracted> {
  const warnings: string[] = [];
  const meta: Record<string, unknown> = {};
  let blocks: Block[] = [];

  switch (type) {
    case "pdf": {
      const { getDocumentProxy, extractText, getMeta } = await import("unpdf");
      let pdf;
      try {
        pdf = await getDocumentProxy(new Uint8Array(bytes));
      } catch (err) {
        const msg = err instanceof Error ? err.message : "";
        if (/password/i.test(msg)) throw new ExtractionError("This PDF is password protected. Remove the password and upload it again.");
        throw new ExtractionError("This PDF could not be opened. It may be damaged.");
      }
      const pages = Math.min(pdf.numPages, MAX_PDF_PAGES);
      if (pdf.numPages > MAX_PDF_PAGES) warnings.push(`Only the first ${MAX_PDF_PAGES} of ${pdf.numPages} pages were indexed.`);
      try {
        const info = (await getMeta(pdf)).info;
        if (info.Title?.trim()) meta.title = info.Title.trim().slice(0, 200);
        if (info.Author?.trim()) meta.author = info.Author.trim().slice(0, 200);
      } catch {
        /* metadata is optional */
      }
      const { text } = await extractText(pdf, { mergePages: false, pages: Array.from({ length: pages }, (_, i) => i + 1) });
      meta.pages = pdf.numPages;
      const pageTexts = (text as string[]).map((t) => t ?? "");
      const empty = pageTexts.filter((t) => t.trim().length < 20).length;
      if (empty === pageTexts.length) {
        throw new ExtractionError("No selectable text was found. This looks like a scanned PDF; run it through OCR first, or paste the text in manually.");
      }
      if (empty > pageTexts.length / 3) warnings.push(`${empty} page(s) had no selectable text (possibly scanned images) and were skipped.`);
      pageTexts.forEach((t, i) => blocks.push(...textToBlocks(t, false, i + 1)));
      await (pdf as unknown as { cleanup?: () => Promise<void> }).cleanup?.().catch(() => {});
      break;
    }
    case "docx": {
      const mammoth = (await import("mammoth")).default;
      const result = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
      blocks = htmlToBlocks(result.value);
      if (result.messages.some((m) => m.type === "error")) warnings.push("Some parts of this document could not be read.");
      break;
    }
    case "xlsx": {
      const sheets = readXlsx(bytes);
      meta.sheets = sheets.map((s) => s.name);
      let rowCount = 0;
      for (const sheet of sheets) {
        const r = rowsToBlocks(sheet.rows, sheets.length > 1 || sheet.name ? sheet.name : undefined);
        rowCount += r.rowCount;
        blocks.push(...r.blocks);
        const columns = (meta.columns ??= {}) as Record<string, string[]>;
        columns[sheet.name] = r.columns.slice(0, 40);
      }
      meta.rows = rowCount;
      if (rowCount > MAX_ROWS) warnings.push(`Only the first ${MAX_ROWS} rows per sheet were indexed.`);
      break;
    }
    case "csv":
    case "tsv": {
      const parsed = Papa.parse<string[]>(decodeText(bytes), { delimiter: type === "tsv" ? "\t" : "", skipEmptyLines: true });
      const r = rowsToBlocks(parsed.data);
      blocks = r.blocks;
      meta.rows = r.rowCount;
      meta.columns = r.columns.slice(0, 40);
      if (parsed.errors.length) warnings.push(`${parsed.errors.length} malformed row(s) were read as best as possible.`);
      break;
    }
    case "html":
      blocks = htmlToBlocks(decodeText(bytes));
      break;
    case "json": {
      const raw = decodeText(bytes);
      try {
        blocks = textToBlocks(JSON.stringify(JSON.parse(raw), null, 2), false);
      } catch {
        throw new ExtractionError("This JSON file is not valid JSON.");
      }
      break;
    }
    case "md":
    case "manual":
      blocks = textToBlocks(decodeText(bytes), true);
      break;
    case "txt":
      blocks = textToBlocks(decodeText(bytes), false);
      break;
  }

  blocks = capText(blocks, warnings);
  if (!blocks.some((b) => b.text.trim().length > 0)) throw new ExtractionError("No readable text was found in this document.");
  return { blocks, meta, warnings };
}
