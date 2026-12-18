import type { AppointmentPatientJourneyInvoice } from "@/services/appointments.service";

export type HistoryTone = "done" | "upcoming" | "dropped" | "attention" | "neutral";

/** How a sitting's status reads: done, still to come, or dropped. */
export function resolveSittingTone(status: string | null | undefined): HistoryTone {
  switch ((status ?? "").trim().toLowerCase()) {
    case "checked out":
      return "done";
    case "scheduled":
    case "pre-op":
    case "engaged":
      return "upcoming";
    case "cancelled":
    case "not available":
      return "dropped";
    default:
      return "neutral";
  }
}

/** Today as YYYY-MM-DD in local time. */
export function localToday(now: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Whether a dated entry belongs to this or an earlier visit. Full Patient Data
 * > Procedures shows this visit and past ones, never what is still to come
 * (27-10-2026); an entry with no date has not happened yet either.
 */
export function isOnOrBeforeToday(
  date: string | null | undefined,
  today: string = localToday(),
): boolean {
  const day = (date ?? "").slice(0, 10);
  return Boolean(day) && day <= today;
}

/** How an invoice's state reads, including the overdue it does not store. */
export function resolveInvoiceState(
  invoice: Pick<
    AppointmentPatientJourneyInvoice,
    "status" | "amountDue" | "dueDate" | "waived"
  >,
  today: string = new Date().toISOString().slice(0, 10),
): { label: string; tone: HistoryTone } {
  const status = (invoice.status ?? "").toLowerCase();
  if (invoice.waived) return { label: "Waived", tone: "neutral" };
  if (status === "cancelled") return { label: "Cancelled", tone: "dropped" };
  if (status === "refunded") return { label: "Refunded", tone: "neutral" };
  if (status === "refunded_pending") {
    return { label: "Refund pending", tone: "attention" };
  }
  const due = Number(invoice.amountDue ?? 0);
  if (due > 0) {
    const overdue = Boolean(invoice.dueDate) && String(invoice.dueDate).slice(0, 10) < today;
    if (overdue) return { label: "Overdue", tone: "attention" };
    return {
      label: status === "partial" ? "Partly paid" : "Due",
      tone: "attention",
    };
  }
  return { label: "Paid", tone: "done" };
}

/** "Consultation fee", not "consultation_fee". */
export function humanizeServiceType(value: string | null | undefined): string | null {
  const text = (value ?? "").trim();
  if (!text || text === "other") return null;
  const spaced = text.replace(/[_-]+/g, " ").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function formatMoney(value: number | null | undefined, currency = "INR") {
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: currency || "INR",
      maximumFractionDigits: 2,
    }).format(Number(value ?? 0));
  } catch {
    return `${currency} ${Number(value ?? 0).toFixed(2)}`;
  }
}
