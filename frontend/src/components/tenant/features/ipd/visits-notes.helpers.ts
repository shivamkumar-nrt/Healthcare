import type { NursingNoteResponseDto } from "@/services/ipd-clinical.service";
import type { ClinicalNote, DoctorVisit, SoapInput } from "@/services/ipd-rounds.service";

export type TimelineFilter = "all" | "doctor" | "nursing";

export type TimelineEntry =
  | { kind: "visit"; id: string; at: string; visit: DoctorVisit }
  | { kind: "doctor-note"; id: string; at: string; note: ClinicalNote }
  | { kind: "nursing-note"; id: string; at: string; note: NursingNoteResponseDto };

/**
 * One chart timeline from doctor visits, doctor notes and nursing notes,
 * newest first. A note is placed at the moment it entered the record: when it
 * was signed, or when it was started if it is still a draft.
 */
export function buildTimeline(
  input: {
    visits: DoctorVisit[];
    doctorNotes: ClinicalNote[];
    nursingNotes: NursingNoteResponseDto[];
  },
  filter: TimelineFilter,
): TimelineEntry[] {
  const entries: TimelineEntry[] = [];
  if (filter !== "nursing") {
    for (const visit of input.visits) {
      entries.push({ kind: "visit", id: visit.id, at: visit.startedAt, visit });
    }
    for (const note of input.doctorNotes) {
      entries.push({
        kind: "doctor-note",
        id: note.id,
        at: note.signedAt ?? note.createdAt,
        note,
      });
    }
  }
  if (filter !== "doctor") {
    for (const note of input.nursingNotes) {
      entries.push({ kind: "nursing-note", id: note.id, at: note.recordedAt, note });
    }
  }
  return entries.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/** A note with nothing in any section cannot be saved. */
export function soapHasContent(soap: SoapInput): boolean {
  return [soap.subjective, soap.objective, soap.assessment, soap.plan].some(
    (section) => (section ?? "").trim().length > 0,
  );
}

/** The sections of a note that were filled in, in SOAP order. */
export function filledSoapSections(
  note: Pick<ClinicalNote, "subjective" | "objective" | "assessment" | "plan">,
): { label: string; text: string }[] {
  return [
    { label: "Subjective", text: note.subjective },
    { label: "Objective", text: note.objective },
    { label: "Assessment", text: note.assessment },
    { label: "Plan", text: note.plan },
  ].flatMap((section) =>
    section.text && section.text.trim() ? [{ label: section.label, text: section.text }] : [],
  );
}

/** "42 min", "1 h 5 min": how long a visit lasted. */
export function formatVisitDuration(minutes: number | null): string {
  if (minutes === null) return "";
  if (minutes < 1) return "under a minute";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/**
 * "Today", "Yesterday" or a short date for a clinic-local YYYY-MM-DD, given
 * today's date in the same form.
 */
export function dayHeading(date: string, today: string): string {
  if (date === today) return "Today";
  const [y, m, d] = today.split("-").map(Number);
  const yesterday = new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
  if (date === yesterday) return "Yesterday";
  const [dy, dm, dd] = date.split("-").map(Number);
  return new Date(Date.UTC(dy, dm - 1, dd)).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
