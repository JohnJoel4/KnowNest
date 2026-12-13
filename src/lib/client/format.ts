export function providerLabel(p: string | null | undefined): string {
  switch (p) {
    case "openai":
      return "OpenAI";
    case "anthropic":
      return "Anthropic";
    case "gemini":
      return "Gemini";
    case "mock":
      return "Mock";
    default:
      return p ?? "Unknown";
  }
}

export function formatUsd(n: number): string {
  if (n === 0) return "$0.00";
  if (n < 0.01) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(2)}`;
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat().format(n);
}

export function groupByDate<T extends { lastMessageAt: string }>(items: T[]): { label: string; items: T[] }[] {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = 86_400_000;
  const groups: Record<string, T[]> = { Today: [], Yesterday: [], "Previous 7 days": [], "Previous 30 days": [], Older: [] };
  for (const item of items) {
    const t = new Date(item.lastMessageAt).getTime();
    if (t >= startOfToday) groups.Today.push(item);
    else if (t >= startOfToday - day) groups.Yesterday.push(item);
    else if (t >= startOfToday - 7 * day) groups["Previous 7 days"].push(item);
    else if (t >= startOfToday - 30 * day) groups["Previous 30 days"].push(item);
    else groups.Older.push(item);
  }
  return Object.entries(groups)
    .filter(([, v]) => v.length)
    .map(([label, items]) => ({ label, items }));
}

export function download(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function categoryLabel(id: string, categories: { id: string; label: string }[]): string {
  return categories.find((c) => c.id === id)?.label ?? id;
}

export function roleLabel(role: string): string {
  return role.charAt(0).toUpperCase() + role.slice(1);
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} d ago`;
  return new Date(iso).toLocaleDateString();
}

export function pageLabel(s: { pageFrom: number | null; pageTo: number | null }): string {
  if (s.pageFrom == null) return "";
  return s.pageTo != null && s.pageTo !== s.pageFrom ? `pp. ${s.pageFrom}–${s.pageTo}` : `p. ${s.pageFrom}`;
}

export const STAGE_LABEL: Record<string, string> = {
  queued: "Queued",
  extracting: "Extracting text",
  cleaning: "Cleaning",
  chunking: "Splitting into passages",
  embedding: "Building semantic index",
  ready: "Ready",
  failed: "Failed",
};
