export interface BillingInvoiceItemUi {
  serviceType: "consultation_fee" | "other";
  description: string;
  qty: number;
  rate: number;
  amount: number;
  /** The line's GST (04-11-2026); 0 on an exempt line or one from before. */
  gstPercent: number;
  cgstAmount: number;
  sgstAmount: number;
}

export interface BillingInvoicePaymentUi {
  id: string;
  amount: number;
  method: string;
  source: string;
  status: string;
  paidAt: string | null;
  transactionReference: string | null;
  gatewayPaymentId: string | null;
  notes: string | null;
  recordedBy: string | null;
}

export interface BillingInvoiceUi {
  id: string;
  invoiceNumber: string;
  patientId: string;
  patientNumber: string;
  patientName: string;
  patientAge: number | null;
  patientGender: string | null;
  patientPhone: string | null;
  patientEmail: string | null;
  consultationId: string | null;
  consultationDisplayId: string | null;
  doctorName: string;
  department: string;
  branch: string;
  date: string;
  dueDate: string | null;
  status: string;
  paymentMethod: string | null;
  paymentDate: string | null;
  transactionId: string | null;
  refundStatus: string | null;
  refundAmount: number | null;
  refundRequestedDate: string | null;
  refundProcessedDate: string | null;
  items: BillingInvoiceItemUi[];
  payments: BillingInvoicePaymentUi[];
  subtotal: number;
  discount: number;
  discountType: string;
  tax: number;
  taxPercent: number;
  total: number;
  amountPaid: number;
  amountDue: number;
  notes: string;
  createdBy: string;
  createdAt: string;
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : fallback;
  }

  if (typeof value === "string" && value.trim()) {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  return fallback;
}

function toDisplayText(value: unknown, fallback = "--"): string {
  if (typeof value !== "string") {
    return fallback;
  }

  const trimmed = value.trim();
  return trimmed || fallback;
}

function toOptionalDate(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed || null;
}

function toOptionalText(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed || null;
}

export function normalizeInvoiceStatus(status: unknown): string {
  const normalized =
    typeof status === "string" ? status.trim().toLowerCase() : "";

  if (normalized === "pending") return "Pending";
  if (normalized === "partial") return "Partial";
  if (normalized === "paid") return "Paid";
  if (normalized === "cancelled") return "Cancelled";
  if (normalized === "overdue") return "Overdue";
  if (normalized === "refunded_pending") return "Refund Pending";
  if (normalized === "refunded") {
    return "Refunded";
  }
  return toDisplayText(status, "Pending");
}

/**
 * The bills that still owe money: unpaid, part-paid, and either of those past
 * its due date (shown as Overdue). The list's Pending card adds these up.
 */
const OUTSTANDING_INVOICE_STATUSES = new Set(["Pending", "Partial", "Overdue"]);

export function isOutstandingInvoiceStatus(status: string): boolean {
  return OUTSTANDING_INVOICE_STATUSES.has(status);
}

/**
 * Whether a bill's displayed status falls under the list's status filter.
 * "Pending" is every bill still owing money, the same bills the Pending card
 * totals; matching the bare status left it empty once those bills went past
 * their due date and read as Overdue (A198).
 */
export function matchesInvoiceStatusFilter(
  status: string,
  filter: string,
): boolean {
  if (filter === "all") return true;
  if (filter === "Pending") return isOutstandingInvoiceStatus(status);
  return status === filter;
}

export function normalizeInvoiceRefundStatus(status: unknown): string | null {
  const normalized =
    typeof status === "string" ? status.trim().toLowerCase() : "";

  if (normalized === "pending") return "Pending";
  if (normalized === "processed") return "Processed";
  if (normalized === "rejected") return "Rejected";
  return null;
}

export function buildInvoiceRefundSummary(input: {
  status: string;
  refundStatus: string | null;
  refundAmount: number | null;
  refundRequestedDate: string | null;
  refundProcessedDate: string | null;
}): string | null {
  const amount =
    typeof input.refundAmount === "number" && Number.isFinite(input.refundAmount)
      ? input.refundAmount
      : null;

  if (input.status === "Refund Pending") {
    if (amount !== null && input.refundRequestedDate) {
      return `Refund pending · ₹${amount.toLocaleString("en-IN")} requested ${formatInvoiceDate(
        input.refundRequestedDate,
        { day: "2-digit", month: "short", year: "numeric" },
      )}`;
    }
    return "Refund pending";
  }

  if (input.status === "Refunded") {
    if (amount !== null && input.refundProcessedDate) {
      return `Refunded · ₹${amount.toLocaleString("en-IN")} on ${formatInvoiceDate(
        input.refundProcessedDate,
        { day: "2-digit", month: "short", year: "numeric" },
      )}`;
    }
    return "Refunded";
  }

  if (input.refundStatus === "Rejected") {
    if (input.refundProcessedDate) {
      return `Refund Rejected · ${formatInvoiceDate(input.refundProcessedDate, {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })}`;
    }
    return "Refund Rejected";
  }

  return null;
}

export function getPatientInitials(name: unknown): string {
  if (typeof name !== "string") {
    return "PT";
  }

  const letters = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("")
    .slice(0, 2);

  return letters || "PT";
}

export function getGenderInitial(gender: unknown): string {
  if (typeof gender !== "string") {
    return "-";
  }

  const trimmed = gender.trim();
  if (!trimmed) {
    return "-";
  }

  return trimmed.charAt(0).toUpperCase();
}

export function formatInvoiceDate(
  value: unknown,
  options: Intl.DateTimeFormatOptions,
): string {
  if (typeof value !== "string" || !value.trim()) {
    return "--";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "--";
  }

  return date.toLocaleDateString("en-IN", options);
}

export function formatInvoiceDateTime(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    return "--";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "--";
  }

  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function normalizeInvoiceRecord(
  invoice: Partial<BillingInvoiceUi> | Partial<BillingInvoice>,
): BillingInvoiceUi {
  const items = Array.isArray(invoice.items)
    ? invoice.items.map((item) => ({
        serviceType:
          item?.serviceType === "consultation_fee"
            ? ("consultation_fee" as const)
            : ("other" as const),
        description: toDisplayText(item?.description, "Item"),
        qty: toFiniteNumber(item?.qty, 0),
        rate: toFiniteNumber(item?.rate, 0),
        amount: toFiniteNumber(item?.amount, 0),
        gstPercent: toFiniteNumber(item?.gstPercent, 0),
        cgstAmount: toFiniteNumber(item?.cgstAmount, 0),
        sgstAmount: toFiniteNumber(item?.sgstAmount, 0),
      }))
    : [];
  const payments = Array.isArray(invoice.payments)
    ? invoice.payments.map((payment) => ({
        id: toDisplayText(payment?.id, ""),
        amount: toFiniteNumber(payment?.amount, 0),
        method: toDisplayText(payment?.method, "--"),
        source: toDisplayText(payment?.source, "--"),
        status: toDisplayText(payment?.status, "--"),
        paidAt: toOptionalDate(payment?.paidAt),
        transactionReference: toOptionalText(payment?.transactionReference),
        gatewayPaymentId: toOptionalText(payment?.gatewayPaymentId),
        notes: toOptionalText(payment?.notes),
        recordedBy: toOptionalText(payment?.recordedBy),
      }))
    : [];

  // Overdue is the server's call, by the clinic's calendar, so the list, its
  // export and the dashboard count the same bills; a record already shaped
  // for the screen keeps the status it has.
  const serverStatus =
    "displayStatus" in invoice ? toOptionalText(invoice.displayStatus) : null;
  const normalizedStatus = serverStatus ?? normalizeInvoiceStatus(invoice.status);

  return {
    id: toDisplayText(invoice.id, ""),
    invoiceNumber: toDisplayText(invoice.invoiceNumber, "--"),
    patientId: toDisplayText(invoice.patientId, "--"),
    patientNumber: toDisplayText(invoice.patientNumber, "--"),
    patientName: toDisplayText(invoice.patientName, "Patient"),
    patientAge:
      typeof invoice.patientAge === "number" &&
      Number.isFinite(invoice.patientAge)
        ? invoice.patientAge
        : null,
    patientGender:
      typeof invoice.patientGender === "string" && invoice.patientGender.trim()
        ? invoice.patientGender
        : null,
    patientPhone:
      typeof invoice.patientPhone === "string" && invoice.patientPhone.trim()
        ? invoice.patientPhone
        : null,
    patientEmail:
      typeof invoice.patientEmail === "string" && invoice.patientEmail.trim()
        ? invoice.patientEmail
        : null,
    consultationId:
      typeof invoice.consultationId === "string" &&
      invoice.consultationId.trim()
        ? invoice.consultationId
        : null,
    consultationDisplayId:
      typeof invoice.consultationDisplayId === "string" &&
      invoice.consultationDisplayId.trim()
        ? invoice.consultationDisplayId
        : null,
    doctorName: toDisplayText(invoice.doctorName, "--"),
    department: toDisplayText(invoice.department, "--"),
    branch: toDisplayText(invoice.branch, "--"),
    date: toDisplayText(invoice.date, ""),
    dueDate: toOptionalDate(invoice.dueDate),
    status: normalizedStatus,
    paymentMethod:
      typeof invoice.paymentMethod === "string" && invoice.paymentMethod.trim()
        ? invoice.paymentMethod
        : null,
    paymentDate: toOptionalDate(invoice.paymentDate),
    transactionId:
      typeof invoice.transactionId === "string" && invoice.transactionId.trim()
        ? invoice.transactionId
        : null,
    refundStatus: normalizeInvoiceRefundStatus(invoice.refundStatus),
    refundAmount:
      invoice.refundAmount == null ? null : toFiniteNumber(invoice.refundAmount),
    refundRequestedDate: toOptionalDate(invoice.refundRequestedDate),
    refundProcessedDate: toOptionalDate(invoice.refundProcessedDate),
    items,
    payments,
    subtotal: toFiniteNumber(invoice.subtotal),
    discount: toFiniteNumber(invoice.discount),
    discountType: toDisplayText(invoice.discountType, "none"),
    tax: toFiniteNumber(invoice.tax),
    taxPercent: toFiniteNumber(invoice.taxPercent),
    total: toFiniteNumber(invoice.total),
    amountPaid: toFiniteNumber(invoice.amountPaid),
    amountDue: toFiniteNumber(invoice.amountDue),
    notes: toDisplayText(invoice.notes, ""),
    createdBy: toDisplayText(invoice.createdBy, "--"),
    createdAt: toDisplayText(invoice.createdAt, ""),
  };
}

function compareTextDesc(left: string, right: string): number {
  return right.localeCompare(left, undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

export function compareInvoicesLatestFirst(
  left: Pick<BillingInvoiceUi, "invoiceNumber" | "date" | "createdAt">,
  right: Pick<BillingInvoiceUi, "invoiceNumber" | "date" | "createdAt">,
): number {
  const invoiceNumberCompare = compareTextDesc(
    left.invoiceNumber,
    right.invoiceNumber,
  );
  if (invoiceNumberCompare !== 0) {
    return invoiceNumberCompare;
  }

  const dateCompare = compareTextDesc(left.date, right.date);
  if (dateCompare !== 0) {
    return dateCompare;
  }

  return compareTextDesc(left.createdAt, right.createdAt);
}

function toLocalDateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * Whether an invoice date (YYYY-MM-DD) falls in the list's date filter,
 * measured from the viewer's own calendar day. The week runs Monday to Sunday.
 */
export function matchesInvoiceDateFilter(
  invoiceDate: string,
  filter: string,
  now: Date = new Date(),
): boolean {
  if (filter === "all") return true;

  const date = invoiceDate.slice(0, 10);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (filter === "today") return date === toLocalDateKey(today);

  if (filter === "yesterday") {
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    return date === toLocalDateKey(yesterday);
  }

  if (filter === "week") {
    const monday = new Date(today);
    monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    return date >= toLocalDateKey(monday) && date <= toLocalDateKey(sunday);
  }

  if (filter === "month") {
    return date.slice(0, 7) === toLocalDateKey(today).slice(0, 7);
  }

  return true;
}
import type { BillingInvoice } from "@/services/billing.service";
