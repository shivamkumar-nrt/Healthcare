import type {
  AppointmentPatientJourneyPrescription,
  AppointmentPatientJourneyPrescriptionItem,
} from "@/services/appointments.service";
import { parseEmrHumanNotes } from "@/lib/emr-note-display";

/** One day in the patient's prescription history. */
export interface PrescriptionHistoryDay {
  /** YYYY-MM-DD, or "undated" for a prescription with no visit day. */
  key: string;
  /** The visit day as a date, null when unknown. */
  date: string | null;
  prescriptions: AppointmentPatientJourneyPrescription[];
  medicationCount: number;
  doctorNames: string[];
  hasDraft: boolean;
}

/**
 * The day a prescription belongs to: its visit, else the day it was signed.
 *
 * `prescribedAt` is a full timestamp, so only its date part is taken — the
 * sidebar's date formatter reads `YYYY-MM-DD` and printed the raw ISO string
 * when it was handed the timestamp.
 */
export function resolvePrescriptionDay(
  prescription: Pick<
    AppointmentPatientJourneyPrescription,
    "visitDate" | "prescribedAt"
  >,
): string | null {
  const day = prescription.visitDate ?? prescription.prescribedAt;
  return day && /^\d{4}-\d{2}-\d{2}/.test(day) ? day.slice(0, 10) : null;
}

/**
 * Prescriptions grouped by visit day, newest first.
 *
 * The server already orders by visit, but pages arrive one at a time and a
 * day can hold two visits, so the grouping and order are settled here over
 * everything loaded so far.
 */
export function groupPrescriptionsByDay(
  prescriptions: AppointmentPatientJourneyPrescription[],
): PrescriptionHistoryDay[] {
  const days = new Map<string, PrescriptionHistoryDay>();
  const seen = new Set<string>();

  for (const prescription of prescriptions) {
    // A page boundary can repeat a row when the list shifts underneath it.
    if (seen.has(prescription.id)) continue;
    seen.add(prescription.id);

    const date = resolvePrescriptionDay(prescription);
    const key = date ?? "undated";
    const day = days.get(key) ?? {
      key,
      date,
      prescriptions: [],
      medicationCount: 0,
      doctorNames: [],
      hasDraft: false,
    };
    day.prescriptions.push(prescription);
    day.medicationCount += prescription.medications?.length ?? 0;
    const doctor = prescription.doctorName?.trim();
    if (doctor && !day.doctorNames.includes(doctor)) {
      day.doctorNames.push(doctor);
    }
    day.hasDraft ||= !prescription.isSigned;
    days.set(key, day);
  }

  return [...days.values()].sort((a, b) => {
    // Undated last; otherwise newest first.
    if (!a.date) return 1;
    if (!b.date) return -1;
    return b.date.localeCompare(a.date);
  });
}

/**
 * How a medicine is taken, in the order it is read out: dose, how often, for
 * how long, by which route. Blank parts are dropped rather than shown as "—".
 */
export function describeMedicationSchedule(
  medication: Pick<
    AppointmentPatientJourneyPrescriptionItem,
    "dosage" | "frequency" | "duration" | "route"
  >,
): string[] {
  return [
    medication.dosage,
    medication.frequency,
    medication.duration,
    medication.route,
  ]
    .map((part) => part?.trim() ?? "")
    .filter(Boolean);
}

/**
 * The part of a prescription's notes that belongs to the prescription.
 *
 * The consultation saves its symptoms, allergies, examination and follow-up
 * into the same `additionalNotes` field behind `[START_CONSULTATION_*]`
 * markers, and the booking's "Consult type: …" line rides along at the top.
 * The Prescriptions tab shows only the doctor's own notes and the follow-up
 * instruction; the rest has its own place on the consultation.
 */
export function extractPrescriptionNotes(
  additionalNotes: string | null | undefined,
): { notes: string; followUp: string } {
  const parsed = parseEmrHumanNotes(additionalNotes);
  const notes = parsed.clinicalNotes
    .split("\n")
    .map((line) => line.replace(/^\s*Consult type:\s*[^•\n]*(?:•\s*)?/i, ""))
    .join("\n")
    .trim();
  return { notes, followUp: parsed.followUpNotes.trim() };
}

/** A medicine's name as compared for duplicates: case and spacing ignored. */
export function normalizeMedicationName(name: string | null | undefined): string {
  return (name ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Which of the medicines being copied from history are not already on the
 * prescription — by name, and once each even if the batch repeats one.
 */
export function pickNewMedications<T extends { medication?: string | null }>(
  existingNames: Iterable<string | null | undefined>,
  incoming: T[],
): { added: T[]; skipped: number } {
  const seen = new Set(
    [...existingNames].map(normalizeMedicationName).filter(Boolean),
  );
  const added: T[] = [];
  let skipped = 0;
  for (const item of incoming) {
    const name = normalizeMedicationName(item.medication);
    if (!name || seen.has(name)) {
      skipped += 1;
      continue;
    }
    seen.add(name);
    added.push(item);
  }
  return { added, skipped };
}

/** "Today", "Yesterday", "12 days ago" — how long since that visit. */
export function describeDaysAgo(date: string | null): string | null {
  if (!date) return null;
  const then = new Date(`${date}T00:00:00`);
  if (Number.isNaN(then.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((today.getTime() - then.getTime()) / 86_400_000);
  if (days < 0) return null;
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 60) return `${days} days ago`;
  const months = Math.round(days / 30);
  if (months < 24) return `${months} months ago`;
  return `${Math.round(days / 365)} years ago`;
}
