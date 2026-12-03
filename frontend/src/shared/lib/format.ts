const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const dateOnly = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const number = new Intl.NumberFormat();

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : dateTime.format(d);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : dateOnly.format(d);
}

export const formatNumber = (n: number) => number.format(n);

export function formatBytes(n: number): string {
  return n >= 1024 * 1024 ? `${Math.round(n / (1024 * 1024))} MB` : `${Math.round(n / 1024)} KB`;
}

/** First non-empty line of an answer, used as its collapsed preview. */
export function getFirstLine(text: string, max = 150): string {
  const line = (text.trim().split("\n")[0] ?? "").replace(/^#+\s*/, "").trim() || "(empty response)";
  return line.length > max ? `${line.slice(0, max).trimEnd()}…` : line;
}
