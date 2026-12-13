"use client";

import type { DocumentDto } from "@/lib/client/types";

export const ACCEPT = ".pdf,.docx,.xlsx,.csv,.tsv,.txt,.text,.log,.md,.markdown,.html,.htm,.json";
export const MAX_BYTES = 4 * 1024 * 1024;
const ALLOWED = new Set(ACCEPT.split(",").map((s) => s.slice(1)));

/** Quick client-side pre-check. The server validates everything again (type, magic bytes, size, archive safety). */
export function precheck(file: File): string | null {
  const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
  if (!ALLOWED.has(ext)) return "This file type isn't supported.";
  if (file.size === 0) return "This file is empty.";
  if (file.size > MAX_BYTES) return "Files must be 4 MB or smaller.";
  return null;
}

/** Uploads one file with progress reporting. Resolves with the created document or rejects with a readable message. */
export function uploadFile(
  url: string,
  fields: Record<string, string>,
  file: File,
  onProgress: (pct: number) => void,
): { promise: Promise<DocumentDto>; abort: () => void } {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<DocumentDto>((resolve, reject) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append("file", file);
    xhr.open("POST", url);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress((e.loaded / e.total) * 100);
    xhr.onload = () => {
      let body: { document?: DocumentDto; error?: { message?: string } } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* ignore */
      }
      if (xhr.status >= 200 && xhr.status < 300 && body.document) resolve(body.document);
      else reject(new Error(body.error?.message ?? (xhr.status === 413 ? "Files must be 4 MB or smaller." : `Upload failed (${xhr.status}).`)));
    };
    xhr.onerror = () => reject(new Error("Network error. Check your connection and try again."));
    xhr.onabort = () => reject(new Error("Upload cancelled."));
    xhr.send(form);
  });
  return { promise, abort: () => xhr.abort() };
}
