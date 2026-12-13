import { unzipSync } from "fflate";

/** Vercel functions accept request bodies up to 4.5 MB, so uploads are capped just below. */
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_FILES_PER_UPLOAD = 10;
const MAX_ZIP_UNCOMPRESSED = 60 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 3000;
const MAX_ZIP_RATIO = 150;

export type FileType = "pdf" | "docx" | "xlsx" | "csv" | "tsv" | "txt" | "md" | "html" | "json" | "manual";

const EXTENSIONS: Record<string, FileType> = {
  pdf: "pdf",
  docx: "docx",
  xlsx: "xlsx",
  csv: "csv",
  tsv: "tsv",
  txt: "txt",
  text: "txt",
  log: "txt",
  md: "md",
  markdown: "md",
  html: "html",
  htm: "html",
  json: "json",
};

export const ACCEPTED_EXTENSIONS = Object.keys(EXTENSIONS);

export class UploadRejected extends Error {}

export function extensionOf(name: string): string {
  const m = /\.([A-Za-z0-9]{1,10})$/.exec(name.trim());
  return m ? m[1].toLowerCase() : "";
}

/** Strips path components and control characters from a client supplied file name. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  const clean = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "").replace(/\s+/g, " ").trim();
  return (clean || "file").slice(0, 180);
}

function startsWith(bytes: Uint8Array, sig: number[]): boolean {
  return sig.every((b, i) => bytes[i] === b);
}

/**
 * Inspects a ZIP container (DOCX, XLSX) without inflating it: rejects archives
 * whose declared size, entry count or compression ratio look like a zip bomb,
 * and checks the parts that identify the format are present.
 */
export function inspectZip(bytes: Uint8Array, required: string): void {
  let total = 0;
  let entries = 0;
  let found = false;
  try {
    unzipSync(bytes, {
      filter(file) {
        entries++;
        total += file.originalSize;
        if (entries > MAX_ZIP_ENTRIES) throw new UploadRejected("The file contains too many parts.");
        if (total > MAX_ZIP_UNCOMPRESSED) throw new UploadRejected("The file expands to an unsafe size.");
        if (file.size > 0 && file.originalSize / file.size > MAX_ZIP_RATIO && file.originalSize > 1024 * 1024) {
          throw new UploadRejected("The file is compressed suspiciously and was rejected.");
        }
        if (file.name === required) found = true;
        return false; // never inflate during inspection
      },
    });
  } catch (err) {
    if (err instanceof UploadRejected) throw err;
    throw new UploadRejected("The file is damaged or is not a valid Office document.");
  }
  if (!found) throw new UploadRejected("The file is not a valid Office document of this type.");
}

function looksLikeText(bytes: Uint8Array): boolean {
  const sample = bytes.subarray(0, Math.min(bytes.length, 64 * 1024));
  for (const b of sample) if (b === 0) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(sample.subarray(0, sample.length - 4 > 0 ? sample.length - 4 : sample.length));
    return true;
  } catch {
    // Allow Windows-1252 style text: reject only if many bytes are control characters.
    let control = 0;
    for (const b of sample) if (b < 9 || (b > 13 && b < 32)) control++;
    return control / Math.max(1, sample.length) < 0.01;
  }
}

/**
 * Decides the file type from the extension and verifies the content matches it
 * (magic bytes for binary formats, UTF-8 text for text formats). Anything else,
 * including executables, legacy .doc/.xls and archives, is rejected.
 */
export function detectFileType(name: string, bytes: Uint8Array): FileType {
  if (bytes.length === 0) throw new UploadRejected("The file is empty.");
  if (bytes.length > MAX_FILE_BYTES) throw new UploadRejected(`Files must be ${Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB or smaller.`);
  const ext = extensionOf(name);
  const type = EXTENSIONS[ext];
  if (!type) {
    throw new UploadRejected(`.${ext || "?"} files are not supported. Use PDF, DOCX, XLSX, CSV, TXT, Markdown, HTML or JSON.`);
  }
  if (startsWith(bytes, [0x4d, 0x5a]) || startsWith(bytes, [0x7f, 0x45, 0x4c, 0x46])) {
    throw new UploadRejected("Executable files are not allowed.");
  }
  if (type === "pdf") {
    const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
    if (!head.includes("%PDF-")) throw new UploadRejected("This file does not look like a valid PDF.");
    return type;
  }
  if (type === "docx" || type === "xlsx") {
    if (!startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) throw new UploadRejected("This file does not look like a valid Office document.");
    inspectZip(bytes, type === "docx" ? "word/document.xml" : "xl/workbook.xml");
    return type;
  }
  if (!looksLikeText(bytes)) throw new UploadRejected("This file does not contain readable text.");
  return type;
}
