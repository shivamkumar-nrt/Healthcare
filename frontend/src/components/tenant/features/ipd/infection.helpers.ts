import type {
  AntibioticGroup,
  InfectionCaseStatus,
  InfectionType,
  IsolationPrecaution,
  ReportCasePayload,
  StartIsolationPayload,
} from "@/services/ipd-infection.service";

/**
 * Infection control (BRD 6.18): the form rules, labels and tones the screens
 * share. The rules mirror `ipd-infection.ts` on the server, which stays the
 * judge; these only catch mistakes before the request is sent.
 */

export const PRECAUTION_GUIDANCE: Record<IsolationPrecaution, string> = {
  Contact: "Gloves and gown for any contact. For MRSA, C. difficile and other resistant organisms.",
  Droplet: "Surgical mask within one metre. For influenza, pertussis, meningococcus.",
  Airborne: "N95 respirator and a single room with the door shut. For tuberculosis, measles, chickenpox.",
  Protective: "Reverse isolation for an immunocompromised patient: protect the patient from others.",
};

/** Badge colours, so a precaution reads the same on the bed board, worklist and chart. */
export const PRECAUTION_CLASS: Record<IsolationPrecaution, string> = {
  Contact: "border-amber-300 bg-amber-50 text-amber-800",
  Droplet: "border-sky-300 bg-sky-50 text-sky-800",
  Airborne: "border-rose-300 bg-rose-50 text-rose-800",
  Protective: "border-violet-300 bg-violet-50 text-violet-800",
};

export const precautionClass = (precaution: string) =>
  PRECAUTION_CLASS[precaution as IsolationPrecaution] ?? "border-gray-300 bg-gray-50 text-gray-700";

export const INFECTION_TYPE_LABELS: Record<InfectionType, string> = {
  CAUTI: "Catheter-associated urinary tract infection",
  CLABSI: "Central line-associated bloodstream infection",
  VAP: "Ventilator-associated pneumonia",
  SSI: "Surgical site infection",
  CDI: "Clostridioides difficile infection",
  MRSA: "MRSA infection",
  Other: "Other infection",
};

export const ISOLATION_LIMITS = { reason: 500, organism: 120, endReason: 300 } as const;
export const CASE_LIMITS = { otherType: 120, organism: 120, notes: 1000, reviewNote: 500 } as const;

/** Onset on stay day 3 or later (admission day = day 1) counts as hospital-acquired. */
export const HAI_ONSET_DAY = 3;
export const MAX_ONSET_BEFORE_ADMISSION_DAYS = 30;
export const ACCESS_TARGET_PERCENT = 60;
/** Days in a report, counted inclusively, as `resolveDayRange` on the server allows. */
export const MAX_REPORT_DAYS = 366;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export const isRealDay = (iso: string) => {
  if (!ISO_DAY.test(iso)) return false;
  const time = Date.parse(`${iso}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === iso;
};

/** Whole days from one clinic date to another; negative when `to` is earlier. */
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export const stayDayOf = (admissionDate: string, onsetDate: string) => daysBetween(admissionDate, onsetDate) + 1;

/** A date shifted by whole days, as YYYY-MM-DD. */
export const shiftDay = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

// ── Isolation ──

export interface IsolationForm {
  precaution: IsolationPrecaution | "";
  organism: string;
  reason: string;
}

export const emptyIsolationForm = (): IsolationForm => ({ precaution: "", organism: "", reason: "" });

export function isolationFormProblem(form: IsolationForm, active: readonly string[] = []): string | null {
  if (!form.precaution) return "Choose a precaution.";
  if (active.includes(form.precaution)) return `${form.precaution} precautions are already in force.`;
  if (form.reason.trim().length < 3) return "Say why the patient is being isolated.";
  if (form.reason.trim().length > ISOLATION_LIMITS.reason) return "The reason is too long.";
  if (form.organism.trim().length > ISOLATION_LIMITS.organism) return "The organism name is too long.";
  return null;
}

export function isolationPayload(form: IsolationForm): StartIsolationPayload {
  return {
    precaution: form.precaution as IsolationPrecaution,
    reason: form.reason.trim(),
    ...(form.organism.trim() ? { organism: form.organism.trim() } : {}),
  };
}

export const endIsolationProblem = (reason: string) =>
  reason.trim().length < 3 ? "Say why isolation is lifted." : null;

/** Precautions that have been lifted: the API's `history` also holds those still in force. */
export const earlierPrecautions = <T extends { active: boolean }>(history: readonly T[]): T[] =>
  history.filter((p) => !p.active);

/** "Contact · Airborne" for a badge; null when nothing is in force. */
export const isolationText = (precautions: readonly string[] | undefined | null) =>
  precautions && precautions.length ? precautions.join(" · ") : null;

// ── Reporting a case ──

export interface CaseForm {
  infectionType: InfectionType | "";
  otherType: string;
  organism: string;
  onsetDate: string;
  notes: string;
}

export const emptyCaseForm = (today: string): CaseForm => ({
  infectionType: "",
  otherType: "",
  organism: "",
  onsetDate: today,
  notes: "",
});

export function caseFormProblem(form: CaseForm, context: { admissionDate: string; today: string }): string | null {
  if (!form.infectionType) return "Choose the infection.";
  if (form.infectionType === "Other" && form.otherType.trim().length < 3) return "Name the infection.";
  if (!isRealDay(form.onsetDate)) return "Give the date the infection began.";
  if (daysBetween(context.today, form.onsetDate) > 0) return "Onset cannot be in the future.";
  if (daysBetween(form.onsetDate, context.admissionDate) > MAX_ONSET_BEFORE_ADMISSION_DAYS) {
    return `Onset cannot be more than ${MAX_ONSET_BEFORE_ADMISSION_DAYS} days before admission.`;
  }
  if (form.organism.trim().length > CASE_LIMITS.organism) return "The organism name is too long.";
  if (form.otherType.trim().length > CASE_LIMITS.otherType) return "The infection name is too long.";
  if (form.notes.trim().length > CASE_LIMITS.notes) return "The notes are too long.";
  return null;
}

export function casePayload(form: CaseForm): ReportCasePayload {
  return {
    infectionType: form.infectionType as InfectionType,
    onsetDate: form.onsetDate,
    ...(form.infectionType === "Other" ? { otherType: form.otherType.trim() } : {}),
    ...(form.organism.trim() ? { organism: form.organism.trim() } : {}),
    ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
  };
}

/**
 * What the server will call the case, shown while the form is filled in so
 * nobody is surprised: "Stay day 4: counts as hospital-acquired".
 */
export function acquisitionPreview(admissionDate: string, onsetDate: string): string | null {
  if (!isRealDay(onsetDate) || !isRealDay(admissionDate)) return null;
  const day = stayDayOf(admissionDate, onsetDate);
  if (day < 1) return "Began before admission: present on admission.";
  return day >= HAI_ONSET_DAY
    ? `Stay day ${day}: counts as hospital-acquired.`
    : `Stay day ${day}: present on admission (hospital-acquired starts on day ${HAI_ONSET_DAY}).`;
}

export function reviewProblem(status: "Confirmed" | "Ruled out" | "", note: string): string | null {
  if (status !== "Confirmed" && status !== "Ruled out") return "Choose Confirmed or Ruled out.";
  if (status === "Ruled out" && note.trim().length < 3) return "Say why the case is ruled out.";
  if (note.trim().length > CASE_LIMITS.reviewNote) return "The note is too long.";
  return null;
}

export const CASE_STATUS_CLASS: Record<InfectionCaseStatus, string> = {
  Suspected: "border-amber-200 bg-amber-50 text-amber-700",
  Confirmed: "border-rose-200 bg-rose-50 text-rose-700",
  "Ruled out": "border-slate-200 bg-slate-100 text-slate-600",
};

// ── Reports ──

export const AWARE_CLASS: Record<AntibioticGroup, string> = {
  Access: "border-emerald-200 bg-emerald-50 text-emerald-700",
  Watch: "border-amber-200 bg-amber-50 text-amber-700",
  Reserve: "border-rose-200 bg-rose-50 text-rose-700",
  Unclassified: "border-slate-200 bg-slate-100 text-slate-600",
};

export type AccessVerdict = "met" | "below" | "none";

/** Whether a ward's Access share meets the WHO target of 60% of antibiotic use. */
export const accessVerdict = (accessPercent: number | null, target = ACCESS_TARGET_PERCENT): AccessVerdict =>
  accessPercent === null ? "none" : accessPercent >= target ? "met" : "below";

/** A rate, or a dash when there were no patient-days to divide by. */
export const rateText = (rate: number | null) => (rate === null ? "—" : rate.toFixed(1));

/** The default report period: the 30 days ending today. */
export const defaultReportRange = (today: string) => ({ from: shiftDay(today, -29), to: today });

export function reportRangeProblem(from: string, to: string): string | null {
  if (!isRealDay(from) || !isRealDay(to)) return "Choose both dates.";
  if (daysBetween(from, to) < 0) return "The start date is after the end date.";
  if (daysBetween(from, to) + 1 > MAX_REPORT_DAYS) return `A report covers at most ${MAX_REPORT_DAYS} days.`;
  return null;
}
