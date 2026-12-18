import type {
  JourneyCounts,
  PatientDispensedMedication,
  PatientJourney,
  JourneyRecord,
  JourneyRecordCategory,
} from "@/services/patient-journey.service";
import { parseEmrHumanNotes } from "@/lib/emr-note-display";

/** `All` plus one chip per category, in the order the register renders them. */
export type RegisterFilter = "ALL" | JourneyRecordCategory;

export const REGISTER_FILTERS: Array<{
  key: RegisterFilter;
  label: string;
  countKey: keyof JourneyCounts;
}> = [
  { key: "ALL", label: "All", countKey: "all" },
  { key: "CONSULT", label: "Consultations", countKey: "consultations" },
  { key: "PRESCRIPTION", label: "Prescriptions", countKey: "prescriptions" },
  { key: "PROCEDURE", label: "Procedures", countKey: "procedures" },
  { key: "COMMUNICATION", label: "Communication", countKey: "communications" },
  { key: "LAB", label: "Labs", countKey: "labs" },
  { key: "PAYMENT", label: "Payments", countKey: "payments" },
];

export const CATEGORY_LABELS: Record<JourneyRecordCategory, string> = {
  CONSULT: "Consult",
  PRESCRIPTION: "Prescription",
  PROCEDURE: "Procedure",
  COMMUNICATION: "Communication",
  LAB: "Lab",
  PAYMENT: "Payment",
};

export interface YearGroup {
  year: string;
  records: JourneyRecord[];
}

/**
 * The right-hand marker on a collapsed row. The backend encodes it as a short
 * string so the register does not need per-category branches to render it.
 */
export type StatusMarker =
  | { kind: "grade"; delta: number }
  | { kind: "amount"; amount: number }
  | { kind: "read" }
  | { kind: "escalated" }
  | { kind: "text"; text: string }
  | null;

export function parseStatusMarker(marker: string | null): StatusMarker {
  if (!marker) {
    return null;
  }
  if (marker.startsWith("GRADE:")) {
    const delta = Number(marker.slice("GRADE:".length));
    return Number.isFinite(delta) ? { kind: "grade", delta } : null;
  }
  if (marker.startsWith("AMOUNT:")) {
    const amount = Number(marker.slice("AMOUNT:".length));
    return Number.isFinite(amount) ? { kind: "amount", amount } : null;
  }
  if (marker === "READ") {
    return { kind: "read" };
  }
  if (marker === "ESCALATED") {
    return { kind: "escalated" };
  }
  return { kind: "text", text: humanise(marker) };
}

/** Turns backend SCREAMING_SNAKE statuses into something readable in a row. */
export function humanise(value: string): string {
  return value
    .toLowerCase()
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function filterRecords(
  records: JourneyRecord[],
  filter: RegisterFilter,
): JourneyRecord[] {
  return filter === "ALL"
    ? records
    : records.filter((record) => record.category === filter);
}

/**
 * "Last contact" on the record: the server's date, which counts chat with the
 * clinic as well as the calls and messages it logged, as the patient portal
 * does (A208). The newest logged one is the fallback for a response from
 * before that field existed.
 */
export function journeyLastContact(
  journey: Pick<PatientJourney, "lastContactDate" | "records">,
): string | null {
  if (journey.lastContactDate !== undefined) {
    return journey.lastContactDate;
  }
  return (
    journey.records.find((record) => record.category === "COMMUNICATION")
      ?.date ?? null
  );
}

/**
 * Buckets records under year headers, newest year first. Records without a
 * usable date fall into an `Undated` bucket rather than being dropped, so the
 * register always accounts for everything the backend returned.
 */
export function groupRecordsByYear(records: JourneyRecord[]): YearGroup[] {
  const buckets = new Map<string, JourneyRecord[]>();

  for (const record of records) {
    const year = /^\d{4}/.test(record.date)
      ? record.date.slice(0, 4)
      : "Undated";
    const existing = buckets.get(year);
    if (existing) {
      existing.push(record);
    } else {
      buckets.set(year, [record]);
    }
  }

  return [...buckets.entries()]
    .sort(([a], [b]) => {
      if (a === "Undated") return 1;
      if (b === "Undated") return -1;
      return b.localeCompare(a);
    })
    .map(([year, groupRecords]) => ({ year, records: groupRecords }));
}

/**
 * Only the newest year opens on load; everything older stays collapsed, which
 * is what keeps a ten-year record readable on one screen.
 */
export function initialExpandedYears(groups: YearGroup[]): Set<string> {
  return groups.length ? new Set([groups[0].year]) : new Set<string>();
}

/** "18:20" as "6:20 PM"; "" when there is no time. */
export function formatRecordTime(value: string | null | undefined): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(value ?? "");
  if (!match) return "";
  const hours = Number(match[1]);
  const suffix = hours >= 12 ? "PM" : "AM";
  return `${hours % 12 || 12}:${match[2]} ${suffix}`;
}

export function formatRecordDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value || "—";
  }
  // Parsed as UTC and formatted from the parts, so a date-only string never
  // shifts a day in a negative-offset timezone.
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  });
}

export function formatGradeDelta(delta: number): string {
  if (delta === 0) {
    return "No change";
  }
  return delta > 0 ? `+${delta}` : `${delta}`;
}

/**
 * Lower grades are better on every scale in use here, so a negative delta is
 * the improving direction.
 */
export function gradeDeltaTone(delta: number): "good" | "bad" | "neutral" {
  if (delta < 0) return "good";
  if (delta > 0) return "bad";
  return "neutral";
}

export function packageProgressPercent(
  completed: number,
  purchased: number,
): number {
  if (purchased <= 0) {
    return 0;
  }
  return Math.min(100, Math.round((completed / purchased) * 100));
}

/**
 * Where a Payments row's money stands (07-12-2026): received green, pending
 * yellow, failed red, overdue deep orange. The server sets it; pending and
 * overdue rows are the bills still owing money.
 */
export type PaymentState = "received" | "pending" | "failed" | "overdue";

export const PAYMENT_STATE_LABELS: Record<PaymentState, string> = {
  received: "Received",
  pending: "Pending",
  failed: "Failed",
  overdue: "Overdue",
};

export function paymentStateOf(record: JourneyRecord): PaymentState | null {
  if (record.category !== "PAYMENT" || !record.detail) {
    return null;
  }
  const state = record.detail.paymentState;
  if (typeof state === "string") {
    return Object.prototype.hasOwnProperty.call(PAYMENT_STATE_LABELS, state)
      ? (state as PaymentState)
      : null;
  }
  // A response from before the server sent the state: the payment's own.
  if (record.detail.status === "success") return "received";
  if (record.detail.status === "failed") return "failed";
  return null;
}

export type MarkerTone = "good" | "warn" | "gold" | "muted";

const GOOD_STATUS_WORDS = [
  "normal",
  "completed",
  "delivered",
  "locked",
  "verified",
  "read",
];
const WARN_STATUS_WORDS = [
  "no_show",
  "cancelled",
  "failed",
  "abnormal",
  "escalated",
  "overdue",
];

/**
 * Colour for a collapsed row's right-hand marker. Amounts are gold, a falling
 * grade is good, and any status word that means the record went wrong reads as
 * a warning — everything else stays muted so the colour carries meaning.
 */
export function statusMarkerTone(marker: StatusMarker): MarkerTone {
  if (!marker) {
    return "muted";
  }
  switch (marker.kind) {
    case "amount":
      return "gold";
    case "read":
      return "good";
    case "escalated":
      return "warn";
    case "grade":
      return marker.delta < 0 ? "good" : marker.delta > 0 ? "warn" : "muted";
    case "text": {
      const normalized = marker.text.toLowerCase().replace(/\s+/g, "_");
      if (GOOD_STATUS_WORDS.includes(normalized)) return "good";
      if (WARN_STATUS_WORDS.includes(normalized)) return "warn";
      return "muted";
    }
  }
}

// ── Advised plans ──

/**
 * What an advised plan totals.
 *
 * Mirrors `calculateTotals` on the backend by name and by rule: the discount is
 * applied **before** GST, and every line is taxed on its own treatment rather
 * than one blended rate over the whole plan — a plan may mix an exempt clinical
 * procedure with a taxable aesthetic one. The two must agree, because this is
 * the figure the patient is shown and that is the figure they are billed.
 */
export interface AdvisedPlanTotals {
  subtotal: number;
  discountAmount: number;
  net: number;
  taxAmount: number;
  payable: number;
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculateAdvisedPlanTotals(
  items: Array<{
    sessions: number;
    rate: number;
    gstPercent?: number;
    taxTreatment?: "exempt" | "taxable";
  }>,
  discountPercent: number,
): AdvisedPlanTotals {
  const discount = Number.isFinite(discountPercent)
    ? Math.min(Math.max(discountPercent, 0), 100)
    : 0;
  const factor = 1 - discount / 100;

  let net = 0;
  let taxAmount = 0;

  for (const item of items) {
    const sessions = Number(item.sessions) || 0;
    const rate = Number(item.rate) || 0;
    const lineNet = round2(sessions * rate * factor);
    net = round2(net + lineNet);

    if (item.taxTreatment === "taxable") {
      const percent = Number(item.gstPercent) || 0;
      taxAmount = round2(taxAmount + round2((lineNet * percent) / 100));
    }
  }

  const subtotal = round2(
    items.reduce(
      (sum, item) => sum + (Number(item.sessions) || 0) * (Number(item.rate) || 0),
      0,
    ),
  );

  return {
    subtotal,
    discountAmount: round2(subtotal - net),
    net,
    taxAmount,
    payable: round2(net + taxAmount),
  };
}

/**
 * A plan advised from a saved procedure package is costed at the package's own
 * price: package + room is the subtotal, the plan's discount comes off that, and
 * GST is charged at the package's rate on what is left (CGST and SGST half each,
 * rounded to paise). Mirrors `packagePlanTotals` on the backend — undiscounted,
 * it is exactly the package's final price.
 */
export function calculatePackagePlanTotals(
  pricing: { packageSubtotal: number; gstPercent: number },
  discountPercent: number,
): AdvisedPlanTotals {
  const discount = Number.isFinite(discountPercent)
    ? Math.min(Math.max(discountPercent, 0), 100)
    : 0;
  const subtotal = round2(Math.max(0, Number(pricing.packageSubtotal) || 0));
  const net = round2(subtotal * (1 - discount / 100));
  const rate = Math.max(0, Number(pricing.gstPercent) || 0);
  const half = rate > 0 ? round2((net * rate) / 100 / 2) : 0;
  const taxAmount = round2(half * 2);

  return {
    subtotal,
    discountAmount: round2(subtotal - net),
    net,
    taxAmount,
    payable: round2(net + taxAmount),
  };
}

/** A saved plan's totals — from its package price when it has one. */
export function advisedPlanTotals(plan: {
  items: Parameters<typeof calculateAdvisedPlanTotals>[0];
  discountPercent: string | number;
  packagePricing?: { packageSubtotal: number; gstPercent: number } | null;
}): AdvisedPlanTotals {
  const discount = Number(plan.discountPercent) || 0;
  return plan.packagePricing
    ? calculatePackagePlanTotals(plan.packagePricing, discount)
    : calculateAdvisedPlanTotals(plan.items, discount);
}

/** The longest interval a plan line may ask for — two years, as the API allows. */
export const ADVISED_INTERVAL_MAX_DAYS = 730;

const INTERVAL_UNITS: Record<string, { days: number; unit: "day" | "week" | "month" }> = {
  d: { days: 1, unit: "day" },
  day: { days: 1, unit: "day" },
  days: { days: 1, unit: "day" },
  w: { days: 7, unit: "week" },
  wk: { days: 7, unit: "week" },
  wks: { days: 7, unit: "week" },
  week: { days: 7, unit: "week" },
  weeks: { days: 7, unit: "week" },
  m: { days: 30, unit: "month" },
  mo: { days: 30, unit: "month" },
  mos: { days: 30, unit: "month" },
  month: { days: 30, unit: "month" },
  months: { days: 30, unit: "month" },
};

export type ParsedAdvisedInterval =
  | { ok: true; days: number | null; label: string }
  | { ok: false; message: string };

/**
 * Reads an interval as the desk types it — "10 days", "3w", "2 months", or a
 * preset such as "4 weeks" — into whole days plus the tidy label it is shown
 * as. A bare number is days. Blank, "—" or "none" is no interval. A month is
 * counted as 30 days.
 */
export function parseAdvisedInterval(input: string | null | undefined): ParsedAdvisedInterval {
  const text = (input ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!text || text === "—" || text === "-" || text === "none") {
    return { ok: true, days: null, label: "—" };
  }

  const match = /^(\d{1,3})\s*([a-z]+)?$/.exec(text);
  const unit = match ? INTERVAL_UNITS[match[2] ?? "days"] : undefined;
  if (!match || !unit) {
    return {
      ok: false,
      message: "Enter a number with days, weeks or months — e.g. 10 days.",
    };
  }

  const count = Number(match[1]);
  const days = count * unit.days;
  if (count < 1 || days > ADVISED_INTERVAL_MAX_DAYS) {
    return {
      ok: false,
      message: "Interval must be between 1 day and 24 months.",
    };
  }

  return {
    ok: true,
    days,
    label: `${count} ${unit.unit}${count === 1 ? "" : "s"}`,
  };
}

/** Days as the plan shows them: whole months, else whole weeks, else days. */
export function formatAdvisedIntervalDays(days: number | null | undefined): string {
  const value = Math.trunc(Number(days));
  if (!Number.isFinite(value) || value <= 0) return "—";
  const [count, unit] =
    value % 30 === 0
      ? [value / 30, "month"]
      : value % 7 === 0
        ? [value / 7, "week"]
        : [value, "day"];
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

/** A saved line's interval in days — `intervalDays`, else the older weeks. */
export function advisedItemIntervalDays(item: {
  intervalWeeks?: number | null;
  intervalDays?: number | null;
}): number | null {
  const days = Number(item.intervalDays);
  if (Number.isFinite(days) && days > 0) return Math.trunc(days);
  const weeks = Number(item.intervalWeeks);
  return Number.isFinite(weeks) && weeks > 0 ? Math.trunc(weeks) * 7 : null;
}

/**
 * The interval fields an advised-plan line is saved with. Weeks are sent as
 * well when the days are whole weeks, so readers of the older field still work.
 * An interval that does not parse is sent as none — the screens block saving
 * before that can happen.
 */
export function advisedIntervalPayload(input: string): {
  intervalDays: number | null;
  intervalWeeks: number | null;
} {
  const parsed = parseAdvisedInterval(input);
  const days = parsed.ok ? parsed.days : null;
  return {
    intervalDays: days,
    intervalWeeks: days !== null && days % 7 === 0 ? days / 7 : null,
  };
}

/**
 * The discount cap with no payment plan chosen, as before 04-11-2026 — and
 * the Per session cap. Kept in step with the backend.
 */
export const ADVISED_DISCOUNT_APPROVAL_THRESHOLD = 10;
export const ADVISED_RATE_OVERRIDE_THRESHOLD = 10;

/** The reason that may take a plan past its cap, with a Director's approval. */
export const DIRECTOR_SPECIAL_DISCOUNT_REASON = "Director-approved special";

/**
 * How much a plan may take off, by how the patient pays (04-11-2026): paying
 * sooner earns more. Mirrors the backend's advised-plan-discount.
 */
const DISCOUNT_CAP_BY_PAYMENT_PLAN: Record<string, number> = {
  "Full payment now": 25,
  "50% now, balance before session 2": 15,
  "Per session": 10,
};

export function discountCapFor(paymentPlan: string | null | undefined): number {
  return (
    DISCOUNT_CAP_BY_PAYMENT_PLAN[paymentPlan?.trim() ?? ""] ??
    ADVISED_DISCOUNT_APPROVAL_THRESHOLD
  );
}

/**
 * The discount to show once a payment plan and reason are picked (04-11-2026):
 * the plan's own discount, applied rather than left at 0. A
 * Director-approved special keeps the amount typed — it is a custom discount.
 * A clinic not giving one can still set 0 afterwards.
 */
export function autoDiscountFor(
  paymentPlan: string | null | undefined,
  discountReason: string | null | undefined,
  current: string,
): string {
  if (discountReason?.trim() === DIRECTOR_SPECIAL_DISCOUNT_REASON) {
    return current;
  }
  return String(discountCapFor(paymentPlan));
}

/**
 * Why the discount cannot be saved as it stands, or null when it can: past
 * the payment plan's cap only a Director-approved special may go.
 */
export function advisedDiscountError(
  discountPercent: number,
  paymentPlan: string | null | undefined,
  discountReason: string | null | undefined,
): string | null {
  const cap = discountCapFor(paymentPlan);
  if (
    discountPercent <= cap ||
    discountReason?.trim() === DIRECTOR_SPECIAL_DISCOUNT_REASON
  ) {
    return null;
  }
  const plan = paymentPlan?.trim();
  return `Up to ${cap}%${plan ? ` for "${plan}"` : ""}. For more, choose "${DIRECTOR_SPECIAL_DISCOUNT_REASON}".`;
}

/**
 * Whether what the user has typed will come back needing approval. Shown while
 * they type so the consequence is visible before they save, not after.
 */
export function advisedPlanNeedsApproval(
  items: Array<{ rate: number; catalogRate?: number | null }>,
  discountPercent: number,
  terms: { paymentPlan?: string | null; discountReason?: string | null } = {},
): string | null {
  if (discountPercent > discountCapFor(terms.paymentPlan)) {
    return `Discount ${discountPercent}% — will need Director approval`;
  }

  const overridden = items.find(
    (item) =>
      typeof item.catalogRate === "number" &&
      item.catalogRate > 0 &&
      Number(item.rate) <
        item.catalogRate * (1 - ADVISED_RATE_OVERRIDE_THRESHOLD / 100),
  );

  return overridden
    ? "Rate priced under the catalogue — will need Director approval"
    : null;
}

export function formatRupees(value: number): string {
  return `₹${Math.round(value).toLocaleString("en-IN")}`;
}

// ── Advised plan vocabulary ──
// The wording an advised plan is written in. It lives here rather than in the
// journey component because the Procedure Record wizard now writes plans too,
// and the injectables gate in particular must be the same four statements in
// both places — the plan records what was confirmed, so two wordings would put
// two different confirmations on the record for the same act.

export const PACKAGE_VALIDITIES = ["3 months", "6 months", "12 months"] as const;

export const PAYMENT_PLANS = [
  "50% now, balance before session 2",
  "Full payment now",
  "Per session",
] as const;

export const PAYMENT_MODES = ["UPI", "Card", "Cash"] as const;

export const INTERVAL_OPTIONS = ["—", "4 weeks", "6 weeks", "8 weeks"] as const;

export const DISCOUNT_REASONS = [
  "Package conversion offer",
  "Loyalty — existing package patient",
  "Camp / promotional",
  "Director-approved special",
] as const;

/**
 * The injectables gate. Held as the four statements themselves rather than a
 * single "confirmed" flag, because the plan records what was confirmed — the
 * wording on screen will move on, the record should not.
 */
export const INJECTABLE_GATE_CHECKS = [
  "Anatomy danger zones reviewed for planned areas; injection plan avoids high-risk vasculature",
  "Hyaluronidase available and in date; vascular occlusion protocol accessible at chairside",
  "Screening flags reviewed; no active infection at site; consent covers vascular events & delayed nodules",
  "Emergency escalation contact confirmed for today",
] as const;

export interface DispensedMedicationRow {
  key: string;
  date: string;
  medicine: string;
  /** Quantity the patient kept: what went out less what came back. */
  qty: string;
  /** "Given for Sotret 20mg Capsule" when the pharmacist substituted. */
  note: string | null;
}

/** One line of the sidebar's "Dispensed by pharmacy" list. */
export function describeDispensedMedication(
  row: PatientDispensedMedication,
  index: number,
): DispensedMedicationRow {
  const net = Math.max(0, row.qty - row.returnedQty);
  const name = row.medicineName.trim();
  const strength = row.strength?.trim() ?? "";
  // Master names often carry the strength already ("Sotret 20mg Capsule").
  const medicine =
    strength && !name.toLowerCase().includes(strength.toLowerCase())
      ? `${name} ${strength}`
      : name;
  return {
    key: `${row.saleId}-${index}`,
    date: formatRecordDate((row.date ?? "").slice(0, 10)),
    medicine,
    qty: row.returnedQty > 0 ? `${net} (${row.returnedQty} returned)` : `${net}`,
    note: row.substitutedForName?.trim()
      ? `Given for ${row.substitutedForName.trim()}`
      : null,
  };
}

/**
 * A consultation's saved notes as labelled sections. The notes are stored
 * with `[START_CONSULTATION_*]` markers between the parts; the register
 * printed them raw, markers and all, as one run-on line (16-10-2026).
 */
export function consultNoteSections(
  notes: string | null | undefined,
): Array<{ label: string; text: string }> {
  const parsed = parseEmrHumanNotes(notes);
  const sections: Array<{ label: string; text: string }> = [];
  for (const line of parsed.clinicalNotes
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .filter(Boolean)) {
    // "Consult type: General Consultation" keeps its own label.
    const labelled = line.match(/^([A-Za-z][A-Za-z ]{1,30}):\s*(.+)$/);
    sections.push(
      labelled
        ? { label: labelled[1], text: labelled[2] }
        : { label: "Notes", text: line },
    );
  }
  if (parsed.symptoms.length) {
    sections.push({ label: "Symptoms", text: parsed.symptoms.join("; ") });
  }
  if (parsed.allergies.length) {
    sections.push({ label: "Allergies", text: parsed.allergies.join(", ") });
  }
  if (parsed.examination) {
    sections.push({ label: "Examination", text: parsed.examination });
  }
  if (parsed.followUpNotes) {
    sections.push({ label: "Follow-up notes", text: parsed.followUpNotes });
  }
  return sections;
}

/** Lab statuses at which the lab has a report to show. */
const LAB_REPORT_READY_STATUSES = new Set([
  "Completed",
  "Report Ready",
  "Report Sent",
  "Delivered",
]);

/**
 * Where a lab record's report opens: the uploaded file, else the report the
 * lab generates once results are verified; none before that.
 */
export function journeyLabReportUrl(record: {
  id: string;
  detail: Record<string, unknown> | null;
}): string | null {
  const detail = record.detail ?? {};
  const uploaded = detail.reportFileUrl;
  if (typeof uploaded === "string" && uploaded) {
    // Only a same-origin path or an http(s) address goes into the link; a
    // `javascript:` value would run on click.
    if (uploaded.startsWith("/") && !uploaded.startsWith("//")) {
      return uploaded;
    }
    try {
      const url = new URL(uploaded);
      if (url.protocol === "https:" || url.protocol === "http:") {
        return url.href;
      }
    } catch {
      // Not a URL; fall through to the generated report.
    }
  }
  return LAB_REPORT_READY_STATUSES.has(String(detail.status ?? ""))
    ? `/api/v1/lab/orders/${encodeURIComponent(record.id)}/report/pdf`
    : null;
}
