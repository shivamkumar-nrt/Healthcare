import type { JourneyRecord } from "@/services/patient-journey.service";
import { formatCurrencySummary } from "@/lib/currency-format";
import type {
  PatientPortalAppointment,
  PatientPortalData,
  PatientPortalEmrMedication,
  PatientPortalEmrVital,
  PatientPortalInvoice,
  PatientPortalPrescription,
  PatientPortalRecord,
} from "@/services/patient-portal.service";
import { portalAppointmentStatusLabel } from "./patient-appointment-progress.helpers";

export type PatientHomeTone = "good" | "warning" | "critical" | "neutral";

const DAY_IN_MS = 24 * 60 * 60 * 1000;

/**
 * Portal dates arrive as plain `YYYY-MM-DD` strings. Parsing them with the bare
 * Date constructor treats them as UTC midnight, which shifts the calendar day for
 * anyone behind UTC — appending the local time component keeps day maths correct.
 */
export function parsePortalDate(value?: string | null): Date | null {
  if (!value) {
    return null;
  }

  const raw = value.trim();
  if (!raw) {
    return null;
  }

  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T00:00:00`)
    : new Date(raw);

  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function startOfDay(date: Date): Date {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

/** Whole calendar days from `now` to `value`. Negative means the date has passed. */
export function daysUntil(
  value?: string | null,
  now: Date = new Date(),
): number | null {
  const target = parsePortalDate(value);
  if (!target) {
    return null;
  }

  return Math.round(
    (startOfDay(target).getTime() - startOfDay(now).getTime()) / DAY_IN_MS,
  );
}

/** Day + month, e.g. "15 Mar". Uses the local-safe parser so the day never slips. */
export function formatDayMonth(value?: string | null): string {
  const date = parsePortalDate(value);
  if (!date) {
    return "—";
  }

  return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
}

/** Day + month + year, e.g. "15 Mar 2026". */
export function formatFullDate(value?: string | null): string {
  const date = parsePortalDate(value);
  if (!date) {
    return "—";
  }

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function resolveGreeting(now: Date = new Date()): string {
  const hours = now.getHours();
  if (hours < 12) {
    return "Good Morning";
  }

  return hours < 17 ? "Good Afternoon" : "Good Evening";
}

/** Human phrasing for a countdown, e.g. "Today", "Tomorrow", "in 3 days", "5 days ago". */
export function formatRelativeDay(
  value?: string | null,
  now: Date = new Date(),
): string | null {
  const days = daysUntil(value, now);
  if (days === null) {
    return null;
  }

  if (days === 0) {
    return "Today";
  }
  if (days === 1) {
    return "Tomorrow";
  }
  if (days === -1) {
    return "Yesterday";
  }
  if (days > 0) {
    return days < 14 ? `in ${days} days` : `in ${Math.round(days / 7)} weeks`;
  }

  const past = Math.abs(days);
  return past < 14 ? `${past} days ago` : `${Math.round(past / 7)} weeks ago`;
}

/**
 * When an appointment starts: its date at its time ("18:45" or "06:45 PM"),
 * or the start of that day when no time is recorded.
 */
export function appointmentStartsAt(
  appointment: Pick<PatientPortalAppointment, "date" | "time">,
): Date | null {
  const day = parsePortalDate(appointment.date);
  if (!day) {
    return null;
  }
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i.exec(
    appointment.time?.trim() ?? "",
  );
  if (!match) {
    return day;
  }
  let hours = Number(match[1]) % 24;
  const meridiem = match[3]?.toUpperCase();
  if (meridiem === "PM" && hours < 12) hours += 12;
  if (meridiem === "AM" && hours === 12) hours = 0;
  const startsAt = new Date(day);
  startsAt.setHours(hours, Number(match[2]), 0, 0);
  return startsAt;
}

/**
 * A visit still counts as "next" for this long after it was due to start, so
 * one in progress does not vanish the minute it begins.
 */
const UPCOMING_GRACE_MS = 60 * 60 * 1000;

/**
 * What is actually still ahead: booked, and not yet past its start time.
 *
 * Status alone is not enough. A visit the clinic never closed stays
 * "Upcoming" for ever, and was shown as the patient's next appointment
 * ("Next … 6 days ago") long after it had passed.
 */
export function getUpcomingAppointments(
  appointments: PatientPortalAppointment[],
  preferredClinicName?: string | null,
  now: Date = new Date(),
): PatientPortalAppointment[] {
  const cutoff = now.getTime() - UPCOMING_GRACE_MS;
  return appointments
    .filter((appointment) => {
      if (appointment.status !== "Upcoming") {
        return false;
      }
      const startsAt = appointmentStartsAt(appointment);
      return !startsAt || startsAt.getTime() >= cutoff;
    })
    .sort((left, right) => {
      if (preferredClinicName) {
        const leftPreferred = left.clinicName === preferredClinicName ? 0 : 1;
        const rightPreferred = right.clinicName === preferredClinicName ? 0 : 1;
        if (leftPreferred !== rightPreferred) {
          return leftPreferred - rightPreferred;
        }
      }

      // Date and time: two visits on one day are in the order they happen.
      const leftDate = appointmentStartsAt(left)?.getTime() ?? 0;
      const rightDate = appointmentStartsAt(right)?.getTime() ?? 0;
      return leftDate - rightDate;
    });
}

/* ── Attention strip ────────────────────────────────────────────────────── */

export type PatientHomeAttentionTone = Extract<
  PatientHomeTone,
  "warning" | "critical"
>;

export type PatientHomeAttentionItem = {
  id: string;
  tone: PatientHomeAttentionTone;
  title: string;
  detail: string;
  actionLabel: string;
  href: string;
};

type AttentionRoutes = {
  invoices: string;
  appointments: string;
  prescriptions: string;
  records: string;
  book: string;
};

function pendingInvoiceTone(
  invoices: PatientPortalInvoice[],
  now: Date,
): "critical" | "warning" {
  const overdue = invoices.some((invoice) => {
    const days = daysUntil(invoice.dueDate || invoice.date, now);
    return days !== null && days < 0;
  });

  return overdue ? "critical" : "warning";
}

export function getRefillAlerts(
  medications: PatientPortalEmrMedication[],
  now: Date = new Date(),
  daysAhead = 7,
): PatientPortalEmrMedication[] {
  return medications.filter((medication) => {
    if (medication.status !== "Active") {
      return false;
    }

    const days = daysUntil(medication.refillDate, now);
    return days !== null && days <= daysAhead;
  });
}

/**
 * A follow-up is only actionable when the date has arrived (or passed) and the
 * patient has not already booked something after it.
 */
export function getDueFollowUps(
  prescriptions: PatientPortalPrescription[],
  appointments: PatientPortalAppointment[],
  now: Date = new Date(),
): PatientPortalPrescription[] {
  const hasUpcoming =
    getUpcomingAppointments(appointments, null, now).length > 0;
  if (hasUpcoming) {
    return [];
  }

  return prescriptions.filter((prescription) => {
    const days = daysUntil(prescription.followUp, now);
    return days !== null && days <= 0;
  });
}

export function buildAttentionItems(
  portalData: PatientPortalData,
  routes: AttentionRoutes,
  now: Date = new Date(),
): PatientHomeAttentionItem[] {
  const items: PatientHomeAttentionItem[] = [];
  const pendingInvoices = portalData.invoices.filter(
    (invoice) => invoice.status === "Pending",
  );

  if (pendingInvoices.length > 0) {
    items.push({
      id: "pending-payments",
      tone: pendingInvoiceTone(pendingInvoices, now),
      title: `${pendingInvoices.length} payment${pendingInvoices.length > 1 ? "s" : ""} pending`,
      detail: pendingInvoices
        .slice(0, 2)
        .map((invoice) => invoice.invoiceNo)
        .join(", "),
      actionLabel: "Pay now",
      href: routes.invoices,
    });
  }

  const refills = getRefillAlerts(portalData.emr.medications, now);
  if (refills.length > 0) {
    const soonest = refills.reduce((earliest, medication) => {
      const current = daysUntil(medication.refillDate, now) ?? 0;
      const best = daysUntil(earliest.refillDate, now) ?? 0;
      return current < best ? medication : earliest;
    });
    const days = daysUntil(soonest.refillDate, now) ?? 0;

    items.push({
      id: "medication-refill",
      tone: days < 0 ? "critical" : "warning",
      title:
        days < 0
          ? `Refill overdue — ${refills.length} medicine${refills.length > 1 ? "s" : ""}`
          : `Refill due — ${refills.length} medicine${refills.length > 1 ? "s" : ""}`,
      detail: `${soonest.name} · ${formatRelativeDay(soonest.refillDate, now) ?? ""}`,
      actionLabel: "View medicines",
      href: routes.prescriptions,
    });
  }

  const followUps = getDueFollowUps(
    portalData.prescriptions,
    portalData.appointments,
    now,
  );
  if (followUps.length > 0) {
    const [followUp] = followUps;
    items.push({
      id: "follow-up-due",
      tone: "warning",
      title: "Follow-up visit due",
      detail: `${followUp.doctorName} · advised ${formatRelativeDay(followUp.followUp, now) ?? ""}`,
      actionLabel: "Book now",
      href: routes.book,
    });
  }

  const flaggedReports = portalData.records.filter(
    (record) => record.status === "Abnormal",
  );
  if (flaggedReports.length > 0) {
    items.push({
      id: "flagged-reports",
      tone: "warning",
      title: `${flaggedReports.length} report${flaggedReports.length > 1 ? "s" : ""} flagged abnormal`,
      detail: flaggedReports
        .slice(0, 2)
        .map((record) => record.title)
        .join(", "),
      actionLabel: "Review",
      href: routes.records,
    });
  }

  return items;
}

/* ── Vitals ─────────────────────────────────────────────────────────────── */

export type PatientHomeVitalTrend = {
  key: string;
  label: string;
  value: string;
  unit: string;
  series: number[];
  delta: number | null;
  deltaLabel: string | null;
  direction: "up" | "down" | "flat" | null;
  tone: PatientHomeTone;
};

type VitalSpec = {
  key: string;
  label: string;
  unit: string;
  /** Which way is clinically better — drives the delta colour, not the arrow. */
  preferred: "lower" | "higher" | "none";
  read: (vital: PatientPortalEmrVital) => number | null;
};

const VITAL_SPECS: VitalSpec[] = [
  {
    key: "bp",
    label: "Blood pressure",
    unit: "mmHg",
    preferred: "lower",
    read: (vital) => {
      const systolic = Number.parseInt(vital.bp?.split("/")[0] ?? "", 10);
      return Number.isFinite(systolic) ? systolic : null;
    },
  },
  {
    key: "sugar",
    label: "Blood sugar",
    unit: "mg/dL",
    preferred: "lower",
    read: (vital) => vital.sugar,
  },
  {
    key: "pulse",
    label: "Pulse",
    unit: "bpm",
    preferred: "none",
    read: (vital) => vital.pulse,
  },
  {
    key: "weight",
    label: "Weight",
    unit: "kg",
    preferred: "lower",
    read: (vital) => vital.weight,
  },
];

function isUsable(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** Oldest → newest, so a sparkline reads left to right in time order. */
export function sortVitalsChronologically(
  vitals: PatientPortalEmrVital[],
): PatientPortalEmrVital[] {
  return [...vitals].sort(
    (left, right) =>
      (parsePortalDate(left.date)?.getTime() ?? 0) -
      (parsePortalDate(right.date)?.getTime() ?? 0),
  );
}

export function buildVitalTrends(
  vitals: PatientPortalEmrVital[],
  maxPoints = 12,
): PatientHomeVitalTrend[] {
  if (vitals.length === 0) {
    return [];
  }

  const chronological = sortVitalsChronologically(vitals);
  const latest = chronological[chronological.length - 1];

  return VITAL_SPECS.map((spec): PatientHomeVitalTrend | null => {
    const series = chronological
      .map((vital) => spec.read(vital))
      .filter(isUsable)
      .slice(-maxPoints);

    const current = spec.read(latest);
    if (!isUsable(current)) {
      return null;
    }

    const previous = series.length > 1 ? series[series.length - 2] : null;
    const delta = previous === null ? null : current - previous;
    const direction =
      delta === null ? null : delta > 0 ? "up" : delta < 0 ? "down" : "flat";

    let tone: PatientHomeTone = "neutral";
    if (delta !== null && direction !== "flat" && spec.preferred !== "none") {
      const improved =
        spec.preferred === "lower" ? direction === "down" : direction === "up";
      tone = improved ? "good" : "warning";
    }

    const displayValue =
      spec.key === "bp" ? (latest.bp ?? String(current)) : String(current);

    return {
      key: spec.key,
      label: spec.label,
      value: displayValue,
      unit: spec.unit,
      series,
      delta,
      deltaLabel:
        delta === null || delta === 0
          ? null
          : `${delta > 0 ? "+" : ""}${Number(delta.toFixed(1))} vs last visit`,
      direction,
      tone,
    };
  }).filter((trend): trend is PatientHomeVitalTrend => trend !== null);
}

/* ── Unified activity register ──────────────────────────────────────────── */

export type PatientHomeActivityKind =
  | "consultation"
  | "prescription"
  | "report"
  | "document"
  | "procedure"
  | "communication"
  | "payment";

export type PatientHomeActivityPillTone =
  "brand" | "good" | "warn" | "gold" | "neutral";

export type PatientHomeActivityPill = {
  label: string;
  tone: PatientHomeActivityPillTone;
};

export type PatientHomeActivityEvent = {
  id: string;
  kind: PatientHomeActivityKind;
  date: string;
  /** HH:mm on that day, when known: the list runs newest first by both. */
  time?: string | null;
  title: string;
  meta: string;
  outcome: string;
  outcomeTone: PatientHomeTone;
  href: string;
  /** Expanded-row body. Empty when the record carries nothing extra to show. */
  detail: string;
  pills: PatientHomeActivityPill[];
  /**
   * The file itself, for a document: the row opens and downloads it where it
   * is, rather than sending the patient to the Records page to find it again.
   */
  fileUrl?: string;
};

type ActivityRoutes = {
  appointments: string;
  invoices: string;
  prescriptions: string;
  records: string;
};

/** Contextually types the pill literals so optional entries can be dropped. */
function compactPills(
  pills: (PatientHomeActivityPill | null)[],
): PatientHomeActivityPill[] {
  return pills.filter((pill): pill is PatientHomeActivityPill => pill !== null);
}

function appointmentOutcomeTone(status: string): PatientHomeTone {
  if (status === "Completed") {
    return "good";
  }
  if (status === "Cancelled") {
    return "critical";
  }
  return status === "Upcoming" ? "neutral" : "neutral";
}

function recordOutcomeTone(status: string): PatientHomeTone {
  if (status === "Normal") {
    return "good";
  }
  if (status === "Abnormal") {
    return "critical";
  }
  return status ? "warning" : "neutral";
}

function mapAppointmentEvents(
  appointments: PatientPortalAppointment[],
  routes: ActivityRoutes,
): PatientHomeActivityEvent[] {
  return appointments.map((appointment) => ({
    id: `appointment-${appointment.id}`,
    kind: "consultation" as const,
    date: appointment.date,
    time: appointment.time || null,
    title: `${appointment.appointmentType || "Consultation"} · ${appointment.doctorName}`,
    meta: [appointment.department, appointment.clinicName]
      .filter(Boolean)
      .join(" · "),
    // Named as the OPD board names it.
    outcome: portalAppointmentStatusLabel(appointment),
    outcomeTone: appointmentOutcomeTone(appointment.status),
    href: `${routes.appointments}/${appointment.id}`,
    detail: appointment.notes,
    pills: compactPills([
      appointment.time ? { label: appointment.time, tone: "neutral" } : null,
      appointment.type ? { label: appointment.type, tone: "neutral" } : null,
      appointment.meeting?.joinUrl
        ? { label: "Video link ready", tone: "good" }
        : null,
    ]),
  }));
}

function mapPrescriptionEvents(
  prescriptions: PatientPortalPrescription[],
  routes: ActivityRoutes,
): PatientHomeActivityEvent[] {
  return prescriptions.map((prescription) => ({
    id: `prescription-${prescription.id}`,
    kind: "prescription" as const,
    date: prescription.date,
    time: prescription.time || null,
    title: prescription.diagnosis || "Prescription issued",
    meta: [prescription.doctorName, prescription.clinicName]
      .filter(Boolean)
      .join(" · "),
    outcome: `${prescription.medicines.length} medicine${prescription.medicines.length === 1 ? "" : "s"}`,
    outcomeTone: "neutral" as const,
    href: routes.prescriptions,
    // `advice` is now the consultation's own Advice (A215), no longer a copy
    // of the clinical notes, so the notes are the next thing to show.
    detail:
      prescription.advice ||
      prescription.clinicalNotes ||
      prescription.followUpNotes,
    pills: prescription.medicines.slice(0, 5).map((medicine) => ({
      label: medicine.dosage
        ? `${medicine.name} · ${medicine.dosage}`
        : medicine.name,
      tone: "brand" as const,
    })),
  }));
}

/**
 * The records that are reports: lab reports - the clinic's own and those
 * from an outside lab - and nothing else. The record list also carries a copy
 * of every prescription, invoice, vitals reading and completed visit - each
 * already has its own chip - and the files the clinic filed (intake form,
 * consent forms), which are Documents, not reports.
 */
export function isReportRecord(
  record: Pick<PatientPortalRecord, "type">,
): boolean {
  return record.type === "Lab Report" || isOutsideLabReport(record);
}

/** A report from an outside lab: the uploaded file itself, opened in place. */
function isOutsideLabReport(record: Pick<PatientPortalRecord, "type">): boolean {
  return record.type === "Outside Lab Report";
}

/** Files the clinic filed against the patient: intake and consent forms etc. */
export function isDocumentRecord(
  record: Pick<PatientPortalRecord, "type">,
): boolean {
  return record.type === "Document" || record.type === "Education Canvas";
}

function mapRecordEvents(
  records: PatientPortalRecord[],
  routes: ActivityRoutes,
): PatientHomeActivityEvent[] {
  return records
    .filter((record) => isReportRecord(record) || isDocumentRecord(record))
    .map((record) => ({
    id: `record-${record.id}`,
    kind: isReportRecord(record) ? ("report" as const) : ("document" as const),
    fileUrl:
      (isDocumentRecord(record) || isOutsideLabReport(record)) && record.fileUrl
        ? record.fileUrl
        : undefined,
    date: record.date,
    time: record.time ?? null,
    title: record.title,
    meta: [record.type, record.clinicName].filter(Boolean).join(" · "),
    outcome: record.status || record.result || "Available",
    outcomeTone: recordOutcomeTone(record.status),
    href: routes.records,
    detail: record.result,
    pills: compactPills([
      record.fileType ? { label: record.fileType, tone: "neutral" } : null,
      record.doctorName ? { label: record.doctorName, tone: "neutral" } : null,
    ]),
  }));
}

function mapInvoiceEvents(
  invoices: PatientPortalInvoice[],
  routes: ActivityRoutes,
  formatAmount: (amount: number, currency?: string | null) => string,
): PatientHomeActivityEvent[] {
  return invoices.map((invoice) => ({
    id: `invoice-${invoice.id}`,
    kind: "payment" as const,
    date: invoice.paidDate || invoice.date,
    time: invoice.paidDate ? (invoice.paidTime ?? null) : null,
    title: invoice.invoiceNo || "Invoice",
    meta: [invoice.clinicName, invoice.status].filter(Boolean).join(" · "),
    outcome: formatAmount(invoice.total, invoice.currency),
    outcomeTone: invoice.status === "Paid" ? "good" : "warning",
    href: `${routes.invoices}/${invoice.id}`,
    detail: invoice.items
      .map(
        (item) =>
          `${item.description} — ${formatAmount(item.amount, invoice.currency)}`,
      )
      .join(" · "),
    pills: compactPills([
      invoice.paymentMethod
        ? { label: invoice.paymentMethod, tone: "neutral" }
        : null,
      invoice.discount > 0
        ? {
            label: `Discount ${formatAmount(invoice.discount, invoice.currency)}`,
            tone: "good",
          }
        : null,
      invoice.status === "Pending"
        ? { label: "Payment pending", tone: "warn" }
        : null,
    ]),
  }));
}

const asText = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";
const asTextList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
const sentence = (value: string) =>
  value
    ? value.charAt(0).toUpperCase() + value.slice(1).toLowerCase().replace(/_/g, " ")
    : "";

/**
 * Procedures and communication from the clinic's own register (its Patient
 * Detail) — the two kinds the portal's feed did not carry. Consultations,
 * prescriptions, labs and payments already come from the portal's own data.
 */
export function mapClinicRecordEvents(
  records: (Pick<JourneyRecord, "id" | "category" | "date" | "title" | "detail"> &
    Partial<Pick<JourneyRecord, "time">>)[],
): PatientHomeActivityEvent[] {
  const events: PatientHomeActivityEvent[] = [];
  for (const record of records) {
    const detail = record.detail ?? {};
    if (record.category === "PROCEDURE") {
      const status = sentence(asText(detail.status));
      events.push({
        id: `clinic-${record.id}`,
        kind: "procedure",
        date: record.date,
        time: record.time ?? null,
        title: record.title,
        meta: ["Procedure", status].filter(Boolean).join(" · "),
        outcome: status || "Recorded",
        outcomeTone: "neutral",
        href: "",
        detail: [
          asText(detail.preNotes),
          asText(detail.postNotes),
          asText(detail.followUpPlan)
            ? `Follow-up: ${asText(detail.followUpPlan)}`
            : "",
        ]
          .filter(Boolean)
          .join(" · "),
        pills: asTextList(detail.areaTreated).map((area) => ({
          label: area,
          tone: "brand" as const,
        })),
      });
    } else if (record.category === "COMMUNICATION") {
      const channel = sentence(asText(detail.channel));
      const direction = sentence(asText(detail.direction));
      const delivery = sentence(asText(detail.deliveryStatus));
      events.push({
        id: `clinic-${record.id}`,
        kind: "communication",
        date: record.date,
        time: record.time ?? null,
        title: record.title,
        meta: [channel, direction].filter(Boolean).join(" · "),
        outcome: delivery || channel || "Logged",
        outcomeTone: "neutral",
        href: "",
        detail: asText(detail.body),
        pills: compactPills([
          channel ? { label: channel, tone: "neutral" } : null,
          asText(detail.staffName)
            ? { label: `Handled by ${asText(detail.staffName)}`, tone: "neutral" }
            : null,
        ]),
      });
    }
  }
  return events;
}

export function buildActivityFeed(
  portalData: PatientPortalData,
  routes: ActivityRoutes,
  formatAmount: (amount: number, currency?: string | null) => string,
  /** The clinic's register, for procedures and communication. */
  clinicRecords: (Pick<
    JourneyRecord,
    "id" | "category" | "date" | "title" | "detail"
  > &
    Partial<Pick<JourneyRecord, "time">>)[] = [],
): PatientHomeActivityEvent[] {
  // Newest first by date and time (27-10-2026); a record known only by its
  // date sorts after the timed ones of that day.
  const sortKey = (event: PatientHomeActivityEvent) =>
    `${String(event.date ?? "").slice(0, 10)}T${toClockTime(event.time) ?? "00:00"}`;
  return [
    ...mapAppointmentEvents(portalData.appointments, routes),
    ...mapPrescriptionEvents(portalData.prescriptions, routes),
    ...mapRecordEvents(portalData.records, routes),
    ...mapClinicRecordEvents(clinicRecords),
    ...mapInvoiceEvents(portalData.invoices, routes, formatAmount),
  ].sort((left, right) => sortKey(right).localeCompare(sortKey(left)));
}

/** "18:20", "18:20:00" or "6:20 PM" as "18:20"; null when it is not a time. */
export function toClockTime(value: string | null | undefined): string | null {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i.exec((value ?? "").trim());
  if (!match) return null;
  let hours = Number(match[1]);
  const meridiem = match[3]?.toUpperCase();
  if (meridiem === "PM" && hours < 12) hours += 12;
  if (meridiem === "AM" && hours === 12) hours = 0;
  return `${String(hours).padStart(2, "0")}:${match[2]}`;
}

/** A time as the row shows it: "6:20 PM"; "" when there is none. */
export function formatActivityTime(value: string | null | undefined): string {
  const clock = toClockTime(value);
  if (!clock) return "";
  const [hours, minutes] = clock.split(":").map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours >= 12 ? "PM" : "AM"}`;
}

export type PatientHomeActivityFilter = {
  id: PatientHomeActivityKind | "all";
  label: string;
  count: number;
};

export function buildActivityFilters(
  events: PatientHomeActivityEvent[],
): PatientHomeActivityFilter[] {
  const countOf = (kind: PatientHomeActivityKind) =>
    events.filter((event) => event.kind === kind).length;

  const filters: PatientHomeActivityFilter[] = [
    { id: "all", label: "All", count: events.length },
    {
      id: "consultation",
      label: "Consultations",
      count: countOf("consultation"),
    },
    {
      id: "prescription",
      label: "Prescriptions",
      count: countOf("prescription"),
    },
    { id: "report", label: "Reports", count: countOf("report") },
    { id: "document", label: "Documents", count: countOf("document") },
    { id: "procedure", label: "Procedures", count: countOf("procedure") },
    {
      id: "communication",
      label: "Communication",
      count: countOf("communication"),
    },
    { id: "payment", label: "Payments", count: countOf("payment") },
  ];

  // Every chip always shows, at zero too: the row is the portal's whole
  // navigation now, and chips that come and go would move under the cursor.
  return filters;
}

export type PatientHomeActivityGroup = {
  year: string;
  events: PatientHomeActivityEvent[];
};

export function groupActivityByYear(
  events: PatientHomeActivityEvent[],
): PatientHomeActivityGroup[] {
  const groups: PatientHomeActivityGroup[] = [];

  events.forEach((event) => {
    const year = String(
      parsePortalDate(event.date)?.getFullYear() ?? "Undated",
    );
    const existing = groups.find((group) => group.year === year);
    if (existing) {
      existing.events.push(event);
      return;
    }

    groups.push({ year, events: [event] });
  });

  return groups;
}

/* ── Health journey ─────────────────────────────────────────────────────── */

export type PatientHomeJourneyEntry = {
  id: string;
  dateLabel: string;
  headline: string;
  body: string;
  isOpen: boolean;
};

function shortDateLabel(value?: string | null): string {
  const date = parsePortalDate(value);
  if (!date) {
    return "—";
  }

  return date.toLocaleDateString("en-IN", { month: "short", year: "2-digit" });
}

/**
 * Point-wise care history built from recorded visit notes, closed off with the
 * patient's currently open item so the timeline always ends on "what's next".
 */
export function buildHealthJourney(
  portalData: PatientPortalData,
  now: Date = new Date(),
  maxEntries = 4,
): PatientHomeJourneyEntry[] {
  const visits = [...portalData.emr.visitNotes]
    .sort(
      (left, right) =>
        (parsePortalDate(left.date)?.getTime() ?? 0) -
        (parsePortalDate(right.date)?.getTime() ?? 0),
    )
    .slice(-maxEntries);

  const entries: PatientHomeJourneyEntry[] = visits.map((visit) => ({
    id: visit.id,
    dateLabel: shortDateLabel(visit.date),
    headline: visit.chiefComplaint || visit.assessment || "Consultation",
    body: [visit.assessment, visit.plan].filter(Boolean).join(" — "),
    isOpen: false,
  }));

  const [nextAppointment] = getUpcomingAppointments(
    portalData.appointments,
    null,
    now,
  );
  if (nextAppointment) {
    entries.push({
      id: `open-${nextAppointment.id}`,
      dateLabel: "Next",
      headline: `${nextAppointment.appointmentType || "Consultation"} with ${nextAppointment.doctorName}`,
      // Not the booking's note: this line runs on every portal page, so the
      // note read as left over from the last booking while booking the next.
      body: [formatRelativeDay(nextAppointment.date, now), nextAppointment.time]
        .filter(Boolean)
        .join(" · "),
      isOpen: true,
    });
  }

  return entries;
}

/* ── Safety flags ───────────────────────────────────────────────────────── */

export type PatientHomeSafetyFlags = {
  allergies: string[];
  history: string[];
};

/**
 * Allergies reach the portal through two independent paths: the patient master
 * record, and whatever the doctor recorded on a prescription. Clinics that only
 * capture allergies during a consultation leave the master field empty, so both
 * sources are merged — otherwise a known allergy silently fails to surface.
 */
export function buildSafetyFlags(
  portalData: PatientPortalData,
): PatientHomeSafetyFlags {
  const dedupe = (values: string[]) => {
    const seen = new Map<string, string>();
    values.forEach((value) => {
      const label = value?.trim();
      // Keep the first spelling seen — the patient record is listed before
      // prescription-derived entries, so its casing wins.
      if (label && !seen.has(label.toLowerCase())) {
        seen.set(label.toLowerCase(), label);
      }
    });

    return [...seen.values()];
  };

  return {
    allergies: dedupe([
      ...portalData.patient.allergies,
      ...portalData.prescriptions.flatMap(
        (prescription) => prescription.allergies,
      ),
    ]),
    history: dedupe(portalData.patient.medicalHistory),
  };
}

/* ── Identity band ──────────────────────────────────────────────────────── */

export type PatientHomeHeaderChipTone = "ok" | "warn" | "gold" | "plain";

export type PatientHomeHeaderChip = {
  label: string;
  tone: PatientHomeHeaderChipTone;
};

/**
 * The status chips on the portal's identity band — what needs the patient's
 * attention, summarised in a line. Shared by every desktop page rather than
 * living on Home, so the band reads the same wherever the patient is.
 */
export function buildPortalHeaderChips(
  portalData: PatientPortalData,
  preferredClinicName: string | null = null,
  now: Date = new Date(),
): PatientHomeHeaderChip[] {
  const upcoming = getUpcomingAppointments(
    portalData.appointments,
    preferredClinicName,
    now,
  );
  const pending = portalData.invoices.filter(
    (invoice) => invoice.status === "Pending",
  );
  const refills = getRefillAlerts(
    portalData.emr.medications.filter(
      (medication) => medication.status === "Active",
    ),
  );
  const allergies = buildSafetyFlags(portalData).allergies;

  const chips: PatientHomeHeaderChip[] = [];

  if (upcoming.length > 0) {
    chips.push({ label: `${upcoming.length} upcoming`, tone: "ok" });
  }
  if (pending.length > 0) {
    chips.push({
      label: `${formatCurrencySummary(
        pending.map((invoice) => ({
          amount: Number(invoice.amountDue ?? invoice.total ?? 0),
          currency: invoice.currency,
        })),
      )} due`,
      tone: "warn",
    });
  }
  if (refills.length > 0) {
    chips.push({ label: `${refills.length} refill due`, tone: "gold" });
  }
  if (allergies.length > 0) {
    chips.push({
      label: `${allergies.length} allerg${allergies.length === 1 ? "y" : "ies"}`,
      tone: "warn",
    });
  }
  if (portalData.patient.insuranceProvider) {
    chips.push({ label: portalData.patient.insuranceProvider, tone: "plain" });
  }

  return chips;
}

/** UHID · age · gender · blood group · city, skipping whatever is not on file. */
export function buildPortalIdentityMeta(
  patient: PatientPortalData["patient"],
): string[] {
  return [
    patient.patientNumber ? `UHID ${patient.patientNumber}` : null,
    patient.age ? `${patient.age} y` : null,
    patient.gender || null,
    patient.bloodGroup ? `Blood ${patient.bloodGroup}` : null,
    patient.city || null,
  ].filter((part): part is string => Boolean(part));
}

/* ── Visits & billing ledger ────────────────────────────────────────────── */

export type PatientHomeVisitSummary = {
  totalVisits: number;
  completedVisits: number;
  cancelledVisits: number;
  lastVisit: string | null;
};

export function buildVisitSummary(
  appointments: PatientPortalAppointment[],
): PatientHomeVisitSummary {
  const completed = appointments.filter(
    (appointment) => appointment.status === "Completed",
  );
  const lastVisit = completed
    .map((appointment) => appointment.date)
    .sort(
      (left, right) =>
        (parsePortalDate(right)?.getTime() ?? 0) -
        (parsePortalDate(left)?.getTime() ?? 0),
    )[0];

  return {
    // Visits that happened. Counting every appointment put upcoming and
    // cancelled bookings into "Total visits" (cancelled ones are shown
    // beside it separately).
    totalVisits: completed.length,
    completedVisits: completed.length,
    cancelledVisits: appointments.filter(
      (appointment) => appointment.status === "Cancelled",
    ).length,
    lastVisit: lastVisit ?? null,
  };
}

export type PatientHomeLedgerItem = {
  id: string;
  date: string;
  label: string;
  mode: string;
  amount: number;
  currency: string;
  href: string;
};

export type PatientHomeLedgerSection = {
  key: string;
  title: string;
  items: PatientHomeLedgerItem[];
  total: number;
  currency: string;
};

/**
 * Splits invoices into an outstanding section and a settled section for the
 * collapsible ledger. Totals are per-section and assume one currency per
 * section — mixed-currency invoices are grouped under the first seen code,
 * which matches how the invoice list already summarises them.
 */
export function buildBillingLedger(
  invoices: PatientPortalInvoice[],
  invoicesRoute: string,
): PatientHomeLedgerSection[] {
  const toItem = (invoice: PatientPortalInvoice): PatientHomeLedgerItem => ({
    id: invoice.id,
    date: invoice.paidDate || invoice.date,
    label: invoice.clinicName || invoice.invoiceNo,
    mode: invoice.paymentMethod || invoice.invoiceNo,
    // An outstanding invoice counts what is still owed, not its full total.
    amount: Number(
      (invoice.status === "Pending" ? invoice.amountDue : undefined) ??
        invoice.total ??
        0,
    ),
    currency: invoice.currency,
    href: `${invoicesRoute}/${invoice.id}`,
  });

  const byDateDesc = (
    left: PatientHomeLedgerItem,
    right: PatientHomeLedgerItem,
  ) =>
    (parsePortalDate(right.date)?.getTime() ?? 0) -
    (parsePortalDate(left.date)?.getTime() ?? 0);

  const build = (
    key: string,
    title: string,
    matching: PatientPortalInvoice[],
  ): PatientHomeLedgerSection | null => {
    if (matching.length === 0) {
      return null;
    }

    const items = matching.map(toItem).sort(byDateDesc);
    return {
      key,
      title,
      items,
      total: items.reduce((sum, item) => sum + item.amount, 0),
      currency: items[0]?.currency ?? "INR",
    };
  };

  return [
    build(
      "outstanding",
      "Outstanding",
      invoices.filter((invoice) => invoice.status === "Pending"),
    ),
    build(
      "settled",
      "Settled",
      invoices.filter((invoice) => invoice.status !== "Pending"),
    ),
  ].filter((section): section is PatientHomeLedgerSection => section !== null);
}

/* ── Sparkline geometry ─────────────────────────────────────────────────── */

/**
 * Maps a numeric series into `viewBox`-space points. A flat series is drawn on the
 * vertical midline instead of collapsing onto the baseline.
 */
export function buildSparklinePoints(
  series: number[],
  width = 100,
  height = 28,
  padding = 3,
): string {
  if (series.length < 2) {
    return "";
  }

  const min = Math.min(...series);
  const max = Math.max(...series);
  const span = max - min;
  const usableHeight = height - padding * 2;
  const step = width / (series.length - 1);

  return series
    .map((value, index) => {
      const ratio = span === 0 ? 0.5 : (value - min) / span;
      const y = padding + (1 - ratio) * usableHeight;
      return `${Number((index * step).toFixed(2))},${Number(y.toFixed(2))}`;
    })
    .join(" ");
}
