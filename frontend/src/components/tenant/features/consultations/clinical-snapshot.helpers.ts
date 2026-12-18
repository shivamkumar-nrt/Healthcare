import type {
  AppointmentPatientJourneyLabOrder,
  AppointmentPatientJourneyNote,
  AppointmentPatientJourneyPrescription,
  AppointmentPatientJourneyPrescriptionItem,
  AppointmentPatientJourneyProcedure,
  PatientProcedureNote,
} from "@/services/appointments.service";

import {
  describeMedicationSchedule,
  groupPrescriptionsByDay,
  normalizeMedicationName,
} from "./prescription-history.helpers";

export interface ClinicalSnapshotInput {
  prescriptions: AppointmentPatientJourneyPrescription[];
  notes: AppointmentPatientJourneyNote[];
  labOrders: AppointmentPatientJourneyLabOrder[];
  procedures: AppointmentPatientJourneyProcedure[];
  procedureNotes: PatientProcedureNote[];
  /** The patient's persistent note, shown as "Observations". */
  importantNotes: string | null;
  /** Today as YYYY-MM-DD; visits after it are not "recent visits" yet. */
  today?: string;
}

export interface ClinicalSnapshot {
  allergies: string[];
  importantNotes: string | null;
  symptoms: string[];
  /** Diagnoses with how often and when they were last recorded. */
  conditions: { name: string; visits: number; lastSeen: string | null }[];
  /** The latest prescription's medicines, with how they are taken. */
  latestPrescription: {
    date: string | null;
    isSigned: boolean;
    doctorName: string;
    medications: { name: string; schedule: string[] }[];
  } | null;
  recentVisits: {
    date: string;
    doctorName: string;
    complaint: string | null;
  }[];
  /** The lab reports, newest first. */
  labReports: {
    date: string;
    tests: string[];
    status: string;
    abnormal: number;
  }[];
  /** Procedures the doctor advised in a consultation. */
  procedures: { name: string; status: string; date: string | null }[];
  /** Nothing at all to show. */
  isEmpty: boolean;
}

const uniqueBy = <T,>(items: T[], key: (item: T) => string) => {
  const seen = new Set<string>();
  return items.filter((item) => {
    const k = key(item);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

const localToday = () => {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

/**
 * What a doctor needs from the record before the patient sits down, in the
 * order the user set (27-10-2026): allergies, important notes (Observations),
 * symptoms, diagnoses, the latest prescription, recent visits up to today,
 * lab reports, and the procedures advised in consultations.
 *
 * Built from the record as it stands — no model involved — so it is there
 * the moment the tab opens; the AI summary is a written read of the same.
 */
export function buildClinicalSnapshot(
  input: ClinicalSnapshotInput,
): ClinicalSnapshot {
  const allergies = uniqueBy(
    input.notes.flatMap((note) => note.allergies ?? []).map((a) => a.trim()),
    (allergy) => allergy.toLowerCase(),
  );

  const symptoms = uniqueBy(
    input.notes.flatMap((note) => note.symptoms ?? []).map((s) => s.trim()),
    (symptom) => symptom.toLowerCase(),
  );

  const isAbnormal = (flag: unknown) => {
    const value = String(flag ?? "").trim().toLowerCase();
    return Boolean(value) && value !== "normal";
  };
  const labReports = input.labOrders
    .map((order) => ({
      date: String(order.orderDate ?? "").slice(0, 10),
      tests: (order.tests ?? [])
        .map((test) => test.testName?.trim())
        .filter((name): name is string => Boolean(name)),
      status: String(order.status ?? ""),
      abnormal: (order.tests ?? []).reduce(
        (count, test) =>
          count + (test.results ?? []).filter((result) => isAbnormal(result?.flag)).length,
        0,
      ),
    }))
    .sort((a, b) => b.date.localeCompare(a.date));

  // Diagnoses from the visits and from the prescriptions, counted per visit.
  const conditionMap = new Map<
    string,
    { name: string; visits: Set<string>; lastSeen: string | null }
  >();
  const addCondition = (name: string, visit: string, date: string | null) => {
    const label = name.trim();
    if (!label) return;
    const key = label.toLowerCase();
    const entry = conditionMap.get(key) ?? {
      name: label,
      visits: new Set<string>(),
      lastSeen: null,
    };
    entry.visits.add(visit);
    if (date && (!entry.lastSeen || date > entry.lastSeen)) {
      entry.lastSeen = date;
    }
    conditionMap.set(key, entry);
  };
  for (const note of input.notes) {
    for (const dx of note.diagnosis ?? []) {
      addCondition(dx, note.appointmentId, note.appointmentDate ?? null);
    }
  }
  for (const rx of input.prescriptions) {
    for (const dx of rx.diagnosis ?? []) {
      addCondition(dx, rx.appointmentId, rx.visitDate ?? null);
    }
  }
  const conditions = [...conditionMap.values()]
    .map((entry) => ({
      name: entry.name,
      visits: entry.visits.size,
      lastSeen: entry.lastSeen,
    }))
    .sort((a, b) => (b.lastSeen ?? "").localeCompare(a.lastSeen ?? ""));

  // The latest day that actually prescribed something.
  const days = groupPrescriptionsByDay(input.prescriptions).filter(
    (day) => day.medicationCount > 0,
  );
  const latestDay = days[0] ?? null;
  const latestMeds: AppointmentPatientJourneyPrescriptionItem[] = latestDay
    ? latestDay.prescriptions.flatMap((rx) => rx.medications ?? [])
    : [];
  const latestPrescription = latestDay
    ? {
        date: latestDay.date,
        isSigned: !latestDay.hasDraft,
        doctorName: latestDay.doctorNames.join(", "),
        medications: uniqueBy(latestMeds, (med) =>
          normalizeMedicationName(med.medication),
        ).map((med) => ({
          name: med.medication,
          schedule: describeMedicationSchedule(med),
        })),
      }
    : null;
  // Up to today: a visit booked for a later date has not happened yet.
  const today = input.today ?? localToday();
  const recentVisits = uniqueBy(input.notes, (note) => note.appointmentId)
    .filter((note) => Boolean(note.appointmentDate) && note.appointmentDate <= today)
    .slice(0, 5)
    .map((note) => ({
      date: note.appointmentDate,
      doctorName: note.doctorName,
      complaint: note.chiefComplaint?.trim() || null,
    }));

  // Only what a doctor advised in a consultation, not every booked sitting.
  const procedures = input.procedureNotes.flatMap((note) =>
    note.plannedProcedures.map((name) => ({
      name,
      status: note.doctorName ? `Advised by ${note.doctorName}` : "Advised by doctor",
      date: note.consultationDate,
    })),
  );

  const importantNotes = input.importantNotes?.trim() || null;
  const isEmpty =
    !allergies.length &&
    !importantNotes &&
    !symptoms.length &&
    !conditions.length &&
    !latestPrescription &&
    !recentVisits.length &&
    !labReports.length &&
    !procedures.length;

  return {
    allergies,
    importantNotes,
    symptoms,
    conditions,
    latestPrescription,
    recentVisits,
    labReports,
    procedures,
    isEmpty,
  };
}
