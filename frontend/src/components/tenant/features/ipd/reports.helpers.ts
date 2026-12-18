export type RangePreset = "today" | "last7" | "last30" | "thisMonth";

export const PRESET_LABELS: Record<RangePreset, string> = {
  today: "Today",
  last7: "Last 7 days",
  last30: "Last 30 days",
  thisMonth: "This month",
};

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** The from and to days (YYYY-MM-DD) of a preset, counted from `today` (a local date). */
export function presetRange(preset: RangePreset, today: Date): { from: string; to: string } {
  const to = iso(today);
  if (preset === "today") return { from: to, to };
  if (preset === "thisMonth") return { from: iso(new Date(today.getFullYear(), today.getMonth(), 1)), to };
  const back = preset === "last7" ? 6 : 29;
  return { from: iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() - back)), to };
}

export function formatPercent(value: number | null): string {
  return value === null ? "—" : `${value}%`;
}

/** "08 Oct" for a YYYY-MM-DD day. */
export function dayLabel(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
}

/**
 * A cell safe to open in a spreadsheet. Text that starts with =, +, - or @ is
 * read by Excel as a formula, and names and notes are typed by people, so such
 * cells are prefixed with an apostrophe. Numbers are left alone.
 */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(columns: { header: string; value: (row: never) => string | number | null | undefined }[], rows: unknown[]): string {
  const lines = [columns.map((c) => csvCell(c.header)).join(",")];
  for (const row of rows) lines.push(columns.map((c) => csvCell(c.value(row as never))).join(","));
  return lines.join("\r\n");
}

/** The widest value in a series, for scaling bars; never zero. */
export function seriesMax(values: number[]): number {
  return Math.max(1, ...values);
}

/**
 * A query string from the parameters that have a value. Anything absent or
 * empty is left out rather than sent as `windowDays=`, which the server would
 * have to interpret.
 */
export function reportQuery(params: Record<string, string | number | undefined>): string {
  return Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== "")
    .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
    .join("&");
}

/**
 * The raw bytes of a base64 payload. `atob` gives one character per byte, so
 * the codes have to be taken one at a time - reading the string as text would
 * mangle every non-ASCII name in a register.
 */
export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
