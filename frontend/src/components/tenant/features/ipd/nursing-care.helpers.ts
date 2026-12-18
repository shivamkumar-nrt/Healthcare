import type { IoBalance, WorklistRow } from "../../../../services/ipd-nursing.service.ts";

/** Colours for the early warning bands. */
export const NEWS_STYLE: Record<string, string> = {
  Low: "border-emerald-200 bg-emerald-500/10 text-emerald-700 dark:border-emerald-900 dark:text-emerald-400",
  "Low-medium": "border-amber-200 bg-amber-500/10 text-amber-700 dark:border-amber-900 dark:text-amber-400",
  Medium: "border-orange-300 bg-orange-500/10 text-orange-700 dark:border-orange-900 dark:text-orange-400",
  High: "border-red-300 bg-red-500/10 text-red-700 dark:border-red-900 dark:text-red-400",
};

/** A patient whose score needs a doctor's attention now. */
export function isNewsUrgent(band: string | null): boolean {
  return band === "Medium" || band === "High";
}

/** "+300 ml", "-150 ml", "0 ml". */
export function formatBalance(ml: number): string {
  return `${ml > 0 ? "+" : ""}${ml} ml`;
}

/** The chart's totals, in one line. */
export function describeBalance(balance: IoBalance): string {
  return `In ${balance.intakeMl} ml · Out ${balance.outputMl} ml · ${formatBalance(balance.balanceMl)}`;
}

/** "overdue by 20 min", "due in 35 min", "due in 3 h", or "" when nothing is recorded. */
export function vitalsDueLabel(row: Pick<WorklistRow, "vitalsStatus" | "vitalsDueAt">, now: number): string {
  if (row.vitalsStatus === "none" || !row.vitalsDueAt) return "No vitals yet";
  const diff = Date.parse(row.vitalsDueAt) - now;
  const minutes = Math.round(Math.abs(diff) / 60000);
  const span = minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
  return diff < 0 ? `Vitals overdue by ${span}` : `Vitals due in ${span}`;
}

/** What needs a nurse's attention on a patient, most urgent first. */
export function attentionItems(row: WorklistRow, now: number): { label: string; tone: "red" | "amber" | "gray" }[] {
  const items: { label: string; tone: "red" | "amber" | "gray" }[] = [];
  if (row.unacknowledgedAlerts > 0) {
    items.push({ label: `${row.unacknowledgedAlerts} urgent note${row.unacknowledgedAlerts === 1 ? "" : "s"} to acknowledge`, tone: "red" });
  }
  if (row.overdueDoses > 0) items.push({ label: `${row.overdueDoses} dose${row.overdueDoses === 1 ? "" : "s"} overdue`, tone: "red" });
  if (row.vitalsStatus === "overdue" || row.vitalsStatus === "none") {
    items.push({ label: vitalsDueLabel(row, now), tone: "red" });
  } else if (row.vitalsStatus === "due-soon") {
    items.push({ label: vitalsDueLabel(row, now), tone: "amber" });
  }
  if (row.dueSoonDoses > 0) items.push({ label: `${row.dueSoonDoses} dose${row.dueSoonDoses === 1 ? "" : "s"} due within the hour`, tone: "amber" });
  if (row.handoverPending) items.push({ label: "Handover to acknowledge", tone: "amber" });
  if (row.carePlansOverdue > 0) items.push({ label: `${row.carePlansOverdue} care plan review${row.carePlansOverdue === 1 ? "" : "s"} overdue`, tone: "gray" });
  return items;
}

/** Datetime-local style label for a fluid entry: "Morning · 09:40". */
export function ioTimeLabel(shift: string, iso: string): string {
  const time = new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
  return `${shift} · ${time}`;
}
