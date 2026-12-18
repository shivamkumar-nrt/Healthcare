import { z } from "zod";

/**
 * The visit's bill, opened from "Raise a bill" on the appointment popup.
 *
 * Every appointment already has its own bill (raised when it is booked, or
 * when the desk first opens it), so this works on that bill rather than
 * starting a second one beside it: charges are added to it or taken off it,
 * and payment is collected against it. These are the rules that screen
 * follows, kept apart from the dialog so they can be tested without one.
 */

export type BillTone = "success" | "warning" | "danger" | "neutral";

/** What the desk calls each state of a bill, and how loudly to say it. */
export function billStatusLabel(status: string | null | undefined): {
  label: string;
  tone: BillTone;
} {
  switch (status) {
    case "paid":
      return { label: "Paid", tone: "success" };
    case "partial":
      return { label: "Partly paid", tone: "warning" };
    case "pending":
      return { label: "Unpaid", tone: "danger" };
    case "cancelled":
      return { label: "Cancelled", tone: "neutral" };
    case "refunded_pending":
      return { label: "Refund pending", tone: "warning" };
    case "refunded":
      return { label: "Refunded", tone: "neutral" };
    default:
      return { label: status ? status : "—", tone: "neutral" };
  }
}

/** A cancelled or refunded bill is closed to every change. */
export function isBillEditable(status: string | null | undefined): boolean {
  return status === "pending" || status === "partial" || status === "paid";
}

/**
 * A settled bill takes no new charge. A free visit is also raised as paid, with
 * nothing collected, and stays open for the charge it needs.
 */
export function canAddCharge(
  status: string | null | undefined,
  amountPaid: number = 0,
): boolean {
  if (status === "paid") return amountPaid <= 0;
  return status === "pending" || status === "partial";
}

/**
 * Whether a line can come off. The consultation fee stays (it is what the
 * bill is for), and nothing comes off once it would leave the bill below what
 * has already been paid — that is a refund, not an edit.
 */
export function canRemoveBillItem(
  item: { serviceType: string; amount: number },
  bill: { status: string; total: number; amountPaid: number },
): boolean {
  if (item.serviceType === "consultation_fee") return false;
  if (!isBillEditable(bill.status)) return false;
  return bill.total - item.amount >= bill.amountPaid - 0.005;
}

/** The reason a line cannot come off, for its disabled button's tooltip. */
export function removeBlockedReason(
  item: { serviceType: string; amount: number },
  bill: { status: string; total: number; amountPaid: number },
): string | null {
  if (item.serviceType === "consultation_fee") {
    return "The consultation fee stays on the bill";
  }
  if (!isBillEditable(bill.status)) {
    return "A cancelled or refunded bill cannot be changed";
  }
  if (!canRemoveBillItem(item, bill)) {
    return "Already paid — refund the payment before removing this charge";
  }
  return null;
}

export const billChargeSchema = z.object({
  description: z
    .string()
    .trim()
    .min(1, "What is the charge for?")
    .max(255, "Keep it under 255 characters"),
  qty: z.coerce
    .number({ error: "Enter a quantity" })
    .int("Whole numbers only")
    .min(1, "At least 1")
    .max(1000, "At most 1000"),
  rate: z.coerce
    .number({ error: "Enter a rate" })
    .gt(0, "Enter a rate above ₹0")
    .max(10_000_000, "That rate is too high")
    .refine(
      (value) => Math.round(value * 100) === value * 100,
      "Rupees and paise only",
    ),
  /** The GST & Taxes entry it is charged at; none is exempt. */
  taxRateId: z.string().nullable().default(null),
});

export type BillChargeFormInput = z.input<typeof billChargeSchema>;
export type BillChargeFormValues = z.output<typeof billChargeSchema>;

export const EMPTY_BILL_CHARGE: BillChargeFormInput = {
  description: "",
  qty: 1,
  rate: "",
  taxRateId: null,
};

/** What the line will come to, as the desk types it. */
export function chargeAmount(qty: unknown, rate: unknown): number {
  const q = Number(qty);
  const r = Number(rate);
  if (!Number.isFinite(q) || !Number.isFinite(r) || q <= 0 || r <= 0) {
    return 0;
  }
  return Math.round(q * r * 100) / 100;
}

export const formatBillRupees = (value: number) =>
  `₹${(Math.round(value * 100) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
