/**
 * Everything the read-only "View Details" of a performed sitting computes, kept
 * apart from the component so it can be tested without rendering: how long the
 * sitting took, how the record's template answers read under their own labels,
 * what the consumables cost, who signed and when, and what the Procedure Log
 * prints per row.
 *
 * The rule throughout: print what was recorded, say "not recorded" where its
 * absence matters clinically, and never invent a value to fill a gap.
 */

import type {
  ProcedureCaseRecord,
  ProcedureCaseSitting,
  ProcedureCaseSummary,
  ProcedureCaseTimelineEntry,
  ProcedureConsumable,
} from "@/services/procedure-record.service";
import {
  COMPLICATION_ITEM,
  PROCEDURE_TEMPLATES,
  normaliseFlagLabels,
  splitMulti,
} from "./procedure-record-templates";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* ───────────────────────────── Duration ───────────────────────────── */

/**
 * Minutes from what a clinician typed in the record's Duration field:
 * "25 min", "25", "1 hr 10 min", "1.5 h", "90 mins", "1:15". Null when the text
 * carries no duration rather than a guess.
 */
export function parseDurationMinutes(
  text: string | null | undefined,
): number | null {
  const value = (text ?? "").trim().toLowerCase();
  if (!value) return null;

  const clock = value.match(/^(\d{1,2}):(\d{2})$/);
  if (clock) {
    return Number(clock[1]) * 60 + Number(clock[2]);
  }

  let minutes = 0;
  let matched = false;
  const hours = value.match(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/);
  if (hours) {
    minutes += Number(hours[1]) * 60;
    matched = true;
  }
  const mins = value.match(/(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|minutes)\b/);
  if (mins) {
    minutes += Number(mins[1]);
    matched = true;
  }
  if (!matched) {
    const bare = value.match(/^(\d+(?:\.\d+)?)$/);
    if (!bare) return null;
    minutes = Number(bare[1]);
  }
  return Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : null;
}

/** Whole minutes from one ISO time to a later one; null if either is missing. */
export function minutesBetween(
  start: string | null | undefined,
  end: string | null | undefined,
): number | null {
  if (!start || !end) return null;
  const from = new Date(start).getTime();
  const to = new Date(end).getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) {
    return null;
  }
  return Math.floor((to - from) / 60000);
}

export type SittingDurationSource = "record" | "sitting" | "timeline";

export interface SittingDuration {
  minutes: number | null;
  source: SittingDurationSource | null;
}

/**
 * How long the sitting took. The clinician's recorded duration wins — it is
 * the clinical account. Then a duration written on the sitting itself (older
 * workflow), then the measured Engaged → Checked Out interval.
 */
export function resolveSittingDuration(input: {
  recordedDuration?: string | null;
  actualDurationMinutes?: unknown;
  engagedAt?: string | null;
  checkedOutAt?: string | null;
}): SittingDuration {
  const recorded = parseDurationMinutes(input.recordedDuration);
  if (recorded !== null) return { minutes: recorded, source: "record" };
  const onSitting = Number(input.actualDurationMinutes);
  if (Number.isFinite(onSitting) && onSitting > 0) {
    return { minutes: Math.round(onSitting), source: "sitting" };
  }
  const measured = minutesBetween(input.engagedAt, input.checkedOutAt);
  if (measured !== null) return { minutes: measured, source: "timeline" };
  return { minutes: null, source: null };
}

export function formatDurationMinutes(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes) || minutes < 0) return "—";
  if (minutes < 1) return "< 1 min";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} min`;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

export function durationSourceLabel(source: SittingDurationSource | null) {
  switch (source) {
    case "record":
      return "as recorded";
    case "sitting":
      return "logged on sitting";
    case "timeline":
      return "Engaged → Checked out";
    default:
      return "";
  }
}

/** Mean of the known durations; "—" when none is known. */
export function averageDurationLabel(durations: Array<number | null>): string {
  const known = durations.filter(
    (value): value is number => value !== null && Number.isFinite(value),
  );
  if (!known.length) return "—";
  return formatDurationMinutes(
    Math.round(known.reduce((sum, value) => sum + value, 0) / known.length),
  );
}

/* ───────────────────────────── People ───────────────────────────── */

/**
 * The display name for a person on the record. Ids resolve through the names
 * the API sent; a value that is not an id is an older record's typed name and
 * is printed as it was written.
 */
export function personName(
  people: Record<string, string>,
  value: string | null | undefined,
): string | null {
  const id = (value ?? "").trim();
  if (!id) return null;
  if (people[id]) return people[id];
  return UUID_PATTERN.test(id) ? null : id;
}

export interface SignOffRow {
  role: string;
  name: string | null;
  at: string | null;
  note: string | null;
}

export function signOffRows(
  record: Pick<ProcedureCaseRecord, "signOffs">,
  people: Record<string, string>,
): SignOffRow[] {
  const { therapist, floorManager, doctor } = record.signOffs ?? {};
  return [
    {
      role: "Therapist",
      name: personName(people, therapist?.userId),
      at: therapist?.at ?? null,
      note: null,
    },
    {
      role: "Floor manager",
      name: personName(people, floorManager?.userId),
      at: floorManager?.at ?? null,
      note: null,
    },
    {
      role: "Doctor review",
      name: personName(people, doctor?.userId),
      at: doctor?.at ?? null,
      note: doctor
        ? doctor.decision === "not_required"
          ? "Review not required"
          : "Approved"
        : null,
    },
  ];
}

/* ───────────────────────── Procedure parameters ───────────────────────── */

export interface DetailRow {
  label: string;
  value: string;
  /** Multi-select answers, shown as chips. */
  values?: string[];
}

export interface DetailGroup {
  title: string;
  rows: DetailRow[];
}

function humanizeKey(key: string): string {
  const spaced = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

const asText = (value: unknown): string =>
  value === null || value === undefined ? "" : String(value).trim();

/**
 * The category's own answers under the template's labels and groups, in the
 * template's order. Answers the template no longer asks for (a record written
 * under an older template) still print, under a readable label, so nothing a
 * clinician recorded disappears.
 */
export function templateParameterGroups(
  category: string,
  categorySpecific: Record<string, unknown> | null | undefined,
): DetailGroup[] {
  const answers = categorySpecific ?? {};
  const template = PROCEDURE_TEMPLATES[category];
  const used = new Set<string>();
  const groups: DetailGroup[] = [];

  for (const group of template?.groups ?? []) {
    const rows: DetailRow[] = [];
    for (const field of group.fields) {
      used.add(field.key);
      const value = asText(answers[field.key]);
      if (!value) continue;
      rows.push(
        field.kind === "multi"
          ? { label: field.label, value, values: splitMulti(value) }
          : { label: field.label, value },
      );
    }
    if (rows.length) groups.push({ title: group.title, rows });
  }

  const extra: DetailRow[] = Object.entries(answers)
    .filter(([key, value]) => !used.has(key) && asText(value))
    .map(([key, value]) => ({ label: humanizeKey(key), value: asText(value) }));
  if (extra.length) {
    groups.push({ title: template ? "Other details" : "Details", rows: extra });
  }
  return groups;
}

/** The record's common "Procedure details" answers, in the form's order. */
const GENERAL_FIELDS: Array<{ key: string; label: string }> = [
  { key: "procedureName", label: "Procedure performed" },
  { key: "sessionNumber", label: "Session" },
  { key: "productDevice", label: "Product / device used" },
  { key: "machineSettings", label: "Machine settings" },
  { key: "areaCovered", label: "Area covered" },
  { key: "duration", label: "Duration (recorded)" },
  { key: "anaesthesia", label: "Anaesthesia" },
  { key: "tolerance", label: "Patient tolerance" },
];

export function generalDetailRows(
  details: Record<string, unknown> | null | undefined,
): DetailRow[] {
  const source = details ?? {};
  const rows: DetailRow[] = [];
  for (const field of GENERAL_FIELDS) {
    const value = asText(source[field.key]);
    if (value) rows.push({ label: field.label, value });
  }
  const pain = source.painScore;
  if (typeof pain === "number" && Number.isFinite(pain)) {
    rows.push({ label: "Pain score", value: `${pain} / 10` });
  }
  return rows;
}

/** Diagnoses / areas with the "Other" chip replaced by what was typed for it. */
export function withOtherText(
  values: string[] | null | undefined,
  otherText: unknown,
): string[] {
  const other = asText(otherText);
  return (values ?? [])
    .map((value) => (value === "Other" && other ? other : value))
    .filter(Boolean);
}

/** The labels of the checklist items that were ticked. */
export function activeFlags(
  flags: Record<string, boolean> | null | undefined,
): string[] {
  return normaliseFlagLabels(
    Object.entries(flags ?? {})
      .filter(([, on]) => on === true)
      .map(([label]) => label),
  );
}

/* ───────────────────────── Response & complications ───────────────────────── */

export type ComplicationState = "yes" | "no" | "not-recorded";

export interface ResponseSummary {
  /** Reactions answered Yes, complication excluded. */
  observed: string[];
  /** Reactions answered No. */
  absent: string[];
  complication: ComplicationState;
  details: string;
}

export function responseSummary(
  immediateResponse: Record<string, unknown> | null | undefined,
): ResponseSummary {
  const response = immediateResponse ?? {};
  const observed: string[] = [];
  const absent: string[] = [];
  for (const [key, value] of Object.entries(response)) {
    if (key === COMPLICATION_ITEM || typeof value !== "boolean") continue;
    (value ? observed : absent).push(key);
  }
  const answer = response[COMPLICATION_ITEM];
  return {
    observed,
    absent,
    complication:
      answer === true ? "yes" : answer === false ? "no" : "not-recorded",
    details: asText(response.details),
  };
}

/** What the log prints under "Complications". */
export function complicationLabel(
  summary: Pick<ProcedureCaseSummary, "recordId" | "complication"> | null,
): { label: string; tone: "alert" | "ok" | "muted" } {
  if (!summary?.recordId) return { label: "Not documented", tone: "muted" };
  if (summary.complication === true) return { label: "Yes", tone: "alert" };
  if (summary.complication === false) return { label: "No", tone: "ok" };
  return { label: "Not recorded", tone: "muted" };
}

/* ───────────────────────────── Consumables ───────────────────────────── */

export interface ConsumableViewRow {
  name: string;
  qty: number;
  batchNo: string | null;
  expiry: string | null;
  unitCost: number | null;
  lineTotal: number | null;
  openedBy: string | null;
  verifiedBy: string | null;
}

export function consumableRows(
  consumables: ProcedureConsumable[] | null | undefined,
  people: Record<string, string>,
): { rows: ConsumableViewRow[]; total: number | null } {
  const rows = (consumables ?? [])
    .filter((line) => line.productName?.trim())
    .map((line) => {
      const qty = Number(line.qty) || 0;
      const unitCost =
        typeof line.unitCost === "number" && Number.isFinite(line.unitCost)
          ? line.unitCost
          : null;
      return {
        name: line.productName.trim(),
        qty,
        batchNo: line.batchNo || null,
        expiry: line.expiry || null,
        unitCost,
        lineTotal:
          unitCost === null ? null : Math.round(unitCost * qty * 100) / 100,
        openedBy: personName(people, line.openedById),
        verifiedBy: personName(people, line.verifiedById),
      };
    });
  const priced = rows.filter((row) => row.lineTotal !== null);
  return {
    rows,
    total: priced.length
      ? Math.round(
          priced.reduce((sum, row) => sum + (row.lineTotal ?? 0), 0) * 100,
        ) / 100
      : null,
  };
}

/* ───────────────────────────── Billing ───────────────────────────── */

export interface BillingLine {
  name: string;
  quantity: number;
  amount: number;
}

/** The sitting's own fee plus its extras — the same lines the booking shows. */
export function sittingBillingLines(
  sitting: Pick<
    ProcedureCaseSitting,
    "procedureName" | "totalCost" | "procedureBaseCost" | "additionalServices"
  >,
): { lines: BillingLine[]; total: number } {
  const fee =
    Number(sitting.totalCost) > 0
      ? Number(sitting.totalCost)
      : Number(sitting.procedureBaseCost) || 0;
  const lines: BillingLine[] = [
    { name: sitting.procedureName || "Procedure", quantity: 1, amount: fee },
    ...(sitting.additionalServices ?? [])
      .filter((line) => line.name?.trim())
      .map((line) => ({
        name: line.name.trim(),
        quantity: Number(line.quantity) || 1,
        amount: Number(line.amount) || 0,
      })),
  ];
  return {
    lines,
    total:
      Math.round(lines.reduce((sum, line) => sum + line.amount, 0) * 100) / 100,
  };
}

/* ───────────────────────────── Follow-up ───────────────────────────── */

export interface FollowUpSummary {
  nextSessionAfter: string | null;
  followUpDate: string | null;
  doctorReviewRequired: string | null;
  plan: string | null;
}

export function followUpSummary(
  record: Pick<ProcedureCaseRecord, "procedureDetails" | "followUpPlan">,
): FollowUpSummary | null {
  const details = record.procedureDetails ?? {};
  const summary: FollowUpSummary = {
    nextSessionAfter: asText(details.nextSessionAfter) || null,
    followUpDate: asText(details.followUpDate) || null,
    doctorReviewRequired: asText(details.doctorReviewRequired) || null,
    plan: asText(record.followUpPlan) || null,
  };
  return Object.values(summary).some(Boolean) ? summary : null;
}

/* ───────────────────────────── Timeline ───────────────────────────── */

export const SITTING_STEPS = [
  "Scheduled",
  "Pre-Op",
  "Engaged",
  "Checked Out",
] as const;

export interface TimelineStep {
  status: string;
  at: string | null;
  by: string | null;
  reached: boolean;
}

/**
 * The four steps of a sitting with the time each was really reached. A step
 * the sitting passed without a logged time is "reached" with no time — shown
 * as done, never given a made-up clock.
 */
export function timelineSteps(
  timeline: ProcedureCaseTimelineEntry[],
  currentStatus: string,
  people: Record<string, string>,
): TimelineStep[] {
  const currentIndex = SITTING_STEPS.indexOf(
    currentStatus as (typeof SITTING_STEPS)[number],
  );
  return SITTING_STEPS.map((status, index) => {
    const entry = [...timeline]
      .reverse()
      .find((item) => item.status === status);
    return {
      status,
      at: entry?.at ?? null,
      by: personName(people, entry?.byUserId),
      reached: Boolean(entry) || (currentIndex >= 0 && index <= currentIndex),
    };
  });
}

/* ───────────────────────────── Procedure Log ───────────────────────────── */

/**
 * The log's people cell: the record's treating doctor and performer. Before a
 * record exists the only person known is the one the sitting was booked with,
 * and that is labelled as the booking rather than passed off as the doctor.
 */
export function logPeopleCell(
  row: { doctorName?: string | null },
  summary: ProcedureCaseSummary | null | undefined,
): {
  doctor: string | null;
  performer: string | null;
  bookedWith: string | null;
} {
  const doctor = summary?.treatingDoctorName ?? null;
  const performer = summary?.performedByName ?? null;
  return {
    doctor,
    performer,
    bookedWith: !doctor && !performer ? row.doctorName?.trim() || null : null,
  };
}

/** Duration for one log row, from its record summary and the sitting. */
export function logRowDuration(
  row: { actualDurationMinutes?: unknown },
  summary: ProcedureCaseSummary | null | undefined,
): SittingDuration {
  return resolveSittingDuration({
    recordedDuration: summary?.recordedDuration,
    actualDurationMinutes: row.actualDurationMinutes,
    engagedAt: summary?.engagedAt,
    checkedOutAt: summary?.checkedOutAt,
  });
}
