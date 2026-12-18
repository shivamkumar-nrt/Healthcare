import type { AppointmentPatientJourneyNote } from "@/services/appointments.service";

/**
 * The notes a visit shows in Full Patient Data > Notes, in this order (user
 * spec, 27-10-2026). Symptoms, allergies, diagnosis and the booking's note
 * are not shown here: they have their own places, and the booking note is a
 * separate note never mixed into the doctor's.
 */
export type PatientNoteKind =
  | "chief-complaint"
  | "follow-up"
  | "clinical-notes"
  | "examination"
  | "advice"
  | "doctor-note";

export interface PatientNoteSection {
  kind: PatientNoteKind;
  label: string;
  /** Free text, for a written note. */
  text?: string;
  /** Separate entries, for a list such as the doctor's points. */
  items?: string[];
}

export const PATIENT_NOTE_LABELS: Record<PatientNoteKind, string> = {
  "chief-complaint": "Chief Complaint",
  "follow-up": "Follow-Up Notes",
  "clinical-notes": "Clinical Notes",
  examination: "Examination Note",
  advice: "Advice",
  "doctor-note": "Doctor Note",
};

const CONSULT_TYPE_PREFIX = /^\s*Consult type:\s*([^•\n]*?)\s*(?:•\s*|\n|$)/i;

/**
 * "Consult type: New consultation • rest" into its two halves.
 *
 * The booking writes the visit type at the head of the appointment's notes,
 * and the consultation copies it into the doctor's notes as well, so both
 * read "Consult type: …" ahead of whatever was actually written.
 */
export function splitConsultTypeNote(value: string | null | undefined): {
  consultType: string | null;
  rest: string;
} {
  const text = value?.trim() ?? "";
  const match = CONSULT_TYPE_PREFIX.exec(text);
  if (!match) {
    return { consultType: null, rest: text };
  }
  return {
    consultType: match[1]?.trim() || null,
    rest: text.slice(match[0].length).trim(),
  };
}

const cleanList = (values: string[] | null | undefined) =>
  (values ?? []).map((value) => value?.trim()).filter(Boolean) as string[];

/**
 * A visit's notes as labelled sections, each saying what kind of note it is,
 * in the order of `PatientNoteKind`. Empty sections are dropped.
 */
export function buildPatientNoteSections(
  note: Pick<
    AppointmentPatientJourneyNote,
    | "chiefComplaint"
    | "followUpNotes"
    | "clinicalNotes"
    | "examination"
    | "generalInstructions"
    | "doctorNote"
    | "appointmentNotes"
  >,
): { consultType: string | null; sections: PatientNoteSection[] } {
  const doctor = splitConsultTypeNote(note.clinicalNotes);
  const booking = splitConsultTypeNote(note.appointmentNotes);
  const sections: PatientNoteSection[] = [];
  const pushText = (kind: PatientNoteKind, text: string | null | undefined) => {
    const value = text?.trim();
    if (value) sections.push({ kind, label: PATIENT_NOTE_LABELS[kind], text: value });
  };

  pushText("chief-complaint", note.chiefComplaint);
  pushText("follow-up", note.followUpNotes);
  pushText("clinical-notes", doctor.rest);
  pushText("examination", note.examination);
  pushText("advice", note.generalInstructions);
  const points = cleanList(note.doctorNote);
  if (points.length) {
    sections.push({ kind: "doctor-note", label: PATIENT_NOTE_LABELS["doctor-note"], items: points });
  }

  return {
    // The consult type still labels the visit; the booking note itself is not shown.
    consultType: booking.consultType ?? doctor.consultType,
    sections,
  };
}
