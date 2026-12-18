import type { IpdFrequency, IpdOrder, OrderSafety } from "../../../../services/ipd-orders.service.ts";

/** Words shown for each way a dose can be left ungiven. */
export const MAR_REASON_LABELS: Record<string, string> = {
  NPO: "Nil by mouth",
  LOW_BP: "Blood pressure too low",
  LOW_HEART_RATE: "Heart rate too low",
  DOCTOR_REQUEST: "Doctor asked to hold",
  PATIENT_REFUSED: "Patient refused",
  PATIENT_AWAY: "Patient away from ward",
  NO_STOCK: "Medicine not available",
  ALREADY_GIVEN: "Already given",
  OTHER: "Other (describe)",
};

export const NOT_GIVEN_STATUSES = [
  { value: "Held", label: "Hold", hint: "Keep it for later; the doctor or nurse decides when" },
  { value: "Refused", label: "Patient refused", hint: "The patient would not take it" },
  { value: "Omitted", label: "Omit", hint: "Skip this dose on purpose" },
  { value: "Missed", label: "Missed", hint: "The time passed and it was not given" },
] as const;

export const FREQUENCY_LABELS: Record<IpdFrequency, string> = {
  STAT: "Immediately (STAT)",
  ONCE: "Once",
  OD: "Once a day",
  BD: "Twice a day",
  TDS: "Three times a day",
  QID: "Four times a day",
  HS: "At bedtime",
  Q4H: "Every 4 hours",
  Q6H: "Every 6 hours",
  Q8H: "Every 8 hours",
  Q12H: "Every 12 hours",
  PRN: "Only when needed (PRN)",
};

const HOUR_MS = 60 * 60 * 1000;

export type DoseTiming = "overdue" | "due" | "upcoming";

/** A scheduled dose can be given from an hour before its time. */
export const EARLY_GIVE_WINDOW_MS = HOUR_MS;

/** Overdue once its time has passed; due within the next hour; otherwise upcoming. */
export function doseTiming(scheduledAt: string, now: number): DoseTiming {
  const at = Date.parse(scheduledAt);
  if (at < now) return "overdue";
  return at - now <= EARLY_GIVE_WINDOW_MS ? "due" : "upcoming";
}

/** "in 3 h", "in 40 min", "2 h late", "15 min late". */
export function timingLabel(scheduledAt: string, now: number): string {
  const diff = Date.parse(scheduledAt) - now;
  const minutes = Math.round(Math.abs(diff) / 60000);
  const span = minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
  return diff < 0 ? `${span} late` : `in ${span}`;
}

/** "500 mg BD, 3 days" — the order in one line. */
export function orderSummary(order: IpdOrder): string {
  const med = order.medication;
  if (!med) return order.instruction ?? "";
  const parts = [`${med.doseAmount} ${med.doseUnit}`, med.route, med.isPrn ? "PRN" : med.frequency];
  if (med.durationDays) parts.push(`${med.durationDays} day${med.durationDays === 1 ? "" : "s"}`);
  return parts.join(" · ");
}

/** The alerts that stop an order going ahead without a reason. */
export function blockingAlerts(safety: OrderSafety): string[] {
  return [
    ...safety.allergies.map((a) => `Patient is allergic to ${a.allergy}`),
    ...safety.duplicates.map((d) => `Already ordered: ${d.medicineName}`),
    ...safety.interactions
      .filter((i) => i.severity === "Major")
      .map((i) => `Major interaction with ${i.withMedicine}: ${i.effect}`),
  ];
}

/** Active and held orders first (newest first), then finished ones. */
export function groupOrders(orders: IpdOrder[]): { current: IpdOrder[]; past: IpdOrder[] } {
  const byNewest = (a: IpdOrder, b: IpdOrder) => Date.parse(b.orderedAt) - Date.parse(a.orderedAt);
  return {
    current: orders.filter((o) => o.status === "Active" || o.status === "Held").sort(byNewest),
    past: orders.filter((o) => o.status === "Completed" || o.status === "Stopped").sort(byNewest),
  };
}
