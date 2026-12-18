import type {
  AppointmentQueueVitalsSummary,
  AppointmentStatusHistoryEvent,
  PrescriptionFulfilment,
} from "@/services/appointments.service";
import type { DiagnosisGrading } from "@/services/diagnosis-grading.service";
import type { PatientDocument } from "@/services/patient-documents.service";
import type { LabOrder } from "@/services/lab.service";

import {
  parseSymptomEntry,
  type SymptomEntry,
} from "./consultation-symptoms.helpers";
import {
  calculateBmi,
  getVitalStatus,
  parseBloodPressure,
  type VitalStatus,
} from "./consultation-vitals.helpers";

/**
 * Read-only views of a finished consultation for the Consultation Record page.
 *
 * Each function turns one stored record into what the page lists, and leaves
 * out what the record does not hold. Nothing here fills a gap with a default:
 * an unrecorded vital is absent, not 0; a booking reason the portal wrote for
 * the patient is not shown as their complaint.
 */

export interface RecordDiagnosis {
  description: string;
  code: string | null;
  /** The consultation screen's own rule: the first diagnosis is the primary. */
  role: "Primary" | "Secondary";
  /** The grading sentence stored for it, when the doctor graded it. */
  grading: {
    text: string | null;
    severeByDefinition: boolean;
    findings: string[];
    assessedAt: string;
  } | null;
}

const DIAGNOSIS_WITH_CODE = /^(.+?)\s*\(([^()]+)\)$/;

function normalizeKey(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

/**
 * The diagnoses as saved ("Psoriasis (L40.0)"), split into name and code, each
 * matched to the grading stored for it.
 */
export function buildRecordDiagnoses(
  entries: readonly string[] | null | undefined,
  gradings: readonly DiagnosisGrading[] | null | undefined,
): RecordDiagnosis[] {
  const byKey = new Map<string, DiagnosisGrading>();
  for (const grading of gradings ?? []) {
    byKey.set(
      `${normalizeKey(grading.diagnosisDescription)}|${normalizeKey(grading.diagnosisCode)}`,
      grading,
    );
    // A name alone also finds it: a code can be added after grading.
    if (!byKey.has(`${normalizeKey(grading.diagnosisDescription)}|*`)) {
      byKey.set(`${normalizeKey(grading.diagnosisDescription)}|*`, grading);
    }
  }

  return (entries ?? [])
    .map((entry) => entry?.trim() ?? "")
    .filter(Boolean)
    .map((entry, index) => {
      const match = entry.match(DIAGNOSIS_WITH_CODE);
      const description = (match?.[1] ?? entry).trim();
      const code = match?.[2]?.trim() || null;
      const grading =
        byKey.get(`${normalizeKey(description)}|${normalizeKey(code)}`) ??
        byKey.get(`${normalizeKey(description)}|*`) ??
        null;
      return {
        description,
        code,
        role: index === 0 ? ("Primary" as const) : ("Secondary" as const),
        grading: grading
          ? {
              text: grading.generatedText?.trim() || null,
              severeByDefinition: grading.severeByDefinition,
              findings: grading.scores
                .filter((score) => Number(score.value) > 0)
                .map((score) => `${score.field} ${score.value}`),
              assessedAt: grading.assessedAt,
            }
          : null,
      };
    });
}

/** The symptoms as the doctor's table holds them: name, where, how long. */
export function buildRecordSymptoms(
  symptoms: readonly string[] | null | undefined,
): SymptomEntry[] {
  return (symptoms ?? [])
    .map((text) => parseSymptomEntry(text))
    .filter((entry) => entry.name.length > 0);
}

export interface RecordVitalReading {
  key: string;
  label: string;
  value: string;
  unit: string;
  /** "none" when no reference range applies (weight, height). */
  status: VitalStatus;
}

function positive(value: number | string | null | undefined): number | null {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function worse(left: VitalStatus, right: VitalStatus): VitalStatus {
  const rank: Record<VitalStatus, number> = {
    none: 0,
    normal: 1,
    warning: 2,
    critical: 3,
  };
  return rank[right] > rank[left] ? right : left;
}

/**
 * The readings actually taken, each with its unit and how it sits against the
 * reference range the vitals entry uses. A reading stored as 0 was not taken.
 */
export function buildRecordVitals(
  vitals: Partial<AppointmentQueueVitalsSummary> | null | undefined,
): RecordVitalReading[] {
  if (!vitals) return [];
  const readings: RecordVitalReading[] = [];

  const { systolic, diastolic } = parseBloodPressure(vitals.bp ?? null);
  const sys = positive(systolic);
  const dia = positive(diastolic);
  if (sys && dia) {
    readings.push({
      key: "bp",
      label: "Blood Pressure",
      value: `${sys}/${dia}`,
      unit: "mmHg",
      status: worse(
        getVitalStatus("systolic", sys),
        getVitalStatus("diastolic", dia),
      ),
    });
  }

  const ranged: Array<
    [keyof AppointmentQueueVitalsSummary, string, string, string]
  > = [
    ["pulse", "pulse", "Pulse Rate", "bpm"],
    ["temp", "temp", "Temperature", "°F"],
    ["spo2", "spo2", "SpO2", "%"],
    ["respiratoryRate", "respiratoryRate", "Respiratory Rate", "/min"],
  ];
  for (const [field, rangeKey, label, unit] of ranged) {
    const value = positive(vitals[field] as number | string | undefined);
    if (value === null) continue;
    readings.push({
      key: field,
      label,
      value: String(value),
      unit,
      status: getVitalStatus(rangeKey, value),
    });
  }

  const weight = positive(vitals.weight);
  const height = positive(vitals.height);
  if (weight !== null) {
    readings.push({
      key: "weight",
      label: "Weight",
      value: String(weight),
      unit: "kg",
      status: "none",
    });
  }
  if (height !== null) {
    readings.push({
      key: "height",
      label: "Height",
      value: String(height),
      unit: "cm",
      status: "none",
    });
  }
  if (weight !== null && height !== null) {
    const bmi = calculateBmi(weight, height);
    if (bmi.value) {
      readings.push({
        key: "bmi",
        label: "BMI",
        value: bmi.value,
        unit: bmi.category ?? "",
        status:
          bmi.category === "Normal"
            ? "normal"
            : bmi.category === "Obese"
              ? "critical"
              : "warning",
      });
    }
  }

  const pain = positive(vitals.painScore);
  if (pain !== null) {
    readings.push({
      key: "painScore",
      label: "Pain Score",
      value: String(pain),
      unit: "/10",
      status: pain >= 7 ? "critical" : pain >= 4 ? "warning" : "normal",
    });
  }

  return readings;
}

/**
 * The text the online booking pages write when the patient leaves no message:
 * "<consultation type> booking". It names the booking, not a complaint.
 */
export function isGeneratedBookingReason(
  reason: string | null | undefined,
): boolean {
  const text = reason?.trim() ?? "";
  return /^[^\n]{1,80}\sbooking$/i.test(text) && !/[.,;:!?]/.test(text);
}

export interface RecordVisitFlow {
  checkedInAt: string | null;
  checkedInBy: string | null;
  startedAt: string | null;
  completedAt: string | null;
  completedBy: string | null;
  /** Minutes from check-in to the consultation starting; null if either is unrecorded. */
  waitMinutes: number | null;
}

function actorOf(
  event: AppointmentStatusHistoryEvent | undefined,
): string | null {
  if (!event) return null;
  if (event.actorName) return event.actorName;
  if (event.actorNamespace === "patient") return "Patient (online)";
  if (event.actorNamespace === "system") return "System";
  return null;
}

/** Check-in, start and completion as the booking's change log recorded them. */
export function getRecordVisitFlow(
  history: readonly AppointmentStatusHistoryEvent[] | null | undefined,
): RecordVisitFlow {
  const events = (history ?? []).filter((event) => event.kind === "status");
  const lastIndexOf = (status: string) =>
    events.map((event) => event.status).lastIndexOf(status);

  const startIndex = lastIndexOf("in_consultation");
  const started = startIndex >= 0 ? events[startIndex] : undefined;
  // The check-in that led to this start, not a later one.
  const checkIn = events
    .slice(0, startIndex >= 0 ? startIndex : events.length)
    .filter((event) => event.status === "checked_in")
    .pop();
  const completed = events
    .slice(startIndex >= 0 ? startIndex + 1 : 0)
    .filter((event) => event.status === "completed")
    .pop();

  const waitMinutes =
    checkIn && started
      ? Math.max(
          0,
          Math.round(
            (new Date(started.at).getTime() - new Date(checkIn.at).getTime()) /
              60000,
          ),
        )
      : null;

  return {
    checkedInAt: checkIn?.at ?? null,
    checkedInBy: actorOf(checkIn),
    startedAt: started?.at ?? null,
    completedAt: completed?.at ?? null,
    completedBy: actorOf(completed),
    waitMinutes: Number.isFinite(waitMinutes) ? waitMinutes : null,
  };
}

export function getBookingActor(
  history: readonly AppointmentStatusHistoryEvent[] | null | undefined,
): { bookedBy: string | null; channel: string | null } {
  const booked = (history ?? []).find((event) => event.kind === "booked");
  if (!booked) return { bookedBy: null, channel: null };
  const channel =
    booked.actorNamespace === "patient"
      ? "Patient portal (online)"
      : booked.actorNamespace === "system"
        ? "System"
        : booked.actorNamespace === "tenant" ||
            booked.actorNamespace === "admin"
          ? "Clinic staff"
          : null;
  return { bookedBy: booked.actorName ?? null, channel };
}

export interface RecordDispensing {
  status: string;
  dispensedLines: number;
  totalLines: number;
  bills: Array<{ code: string; invoiceNumber: string | null; date: string }>;
}

/** How far the pharmacy got with this prescription, when it reached the pharmacy. */
export function buildRecordDispensing(
  fulfilment: PrescriptionFulfilment | null | undefined,
): RecordDispensing | null {
  if (!fulfilment || fulfilment.lines.length === 0) return null;
  return {
    status: fulfilment.status,
    dispensedLines: fulfilment.lines.filter((line) => line.dispensedQty > 0)
      .length,
    totalLines: fulfilment.lines.length,
    bills: fulfilment.sales.map((sale) => ({
      code: sale.code,
      invoiceNumber: sale.invoiceNumber,
      date: sale.date,
    })),
  };
}

export interface RecordDocument {
  id: string;
  title: string;
  kind: string;
  url: string;
  createdAt: string | null;
  source: "document" | "lab-report";
}

/**
 * Files attached to this visit: documents filed against the appointment and the
 * reports uploaded to its lab orders.
 */
export function buildRecordDocuments(input: {
  appointmentId: string;
  documents: readonly PatientDocument[] | null | undefined;
  labOrders: readonly LabOrder[] | null | undefined;
}): RecordDocument[] {
  const documents: RecordDocument[] = (input.documents ?? [])
    .filter((document) => document.appointmentId === input.appointmentId)
    .filter((document) => Boolean(document.fileUrl))
    .map((document) => ({
      id: document.id,
      title: document.title || "Document",
      kind: document.documentType,
      url: document.fileUrl,
      createdAt: document.createdAt ?? null,
      source: "document" as const,
    }));
  const reports: RecordDocument[] = (input.labOrders ?? [])
    .filter((order) => Boolean(order.reportFileUrl))
    .map((order) => ({
      id: `lab-${order.id}`,
      title: order.reportFileName || "Lab report",
      kind: "Lab report",
      url: order.reportFileUrl as string,
      createdAt: order.reportUploadedAt ?? null,
      source: "lab-report" as const,
    }));
  return [...documents, ...reports];
}

/** "2026-10-29" → "Thu, 29 Oct 2026"; anything else is returned as given. */
export function formatRecordDate(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const day = value.slice(0, 10);
  const date = new Date(`${day}T00:00:00`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/** An ISO timestamp as "15 Oct 2026, 10:33 AM". */
export function formatRecordStamp(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  // A date with no time (a lab order's order date) is shown as the day alone,
  // not at a midnight nobody recorded.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return formatRecordDate(value);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date
    .toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    })
    .replace(/\b(am|pm)\b/, (part) => part.toUpperCase());
}

/** "14:30" → "02:30 PM"; anything else unchanged. */
export function formatRecordClock(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const match = value.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return value;
  const hours = Number(match[1]);
  const suffix = hours >= 12 ? "PM" : "AM";
  return `${String(hours % 12 || 12).padStart(2, "0")}:${match[2]} ${suffix}`;
}
