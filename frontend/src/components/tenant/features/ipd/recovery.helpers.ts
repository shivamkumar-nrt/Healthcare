import type {
  RecoveryDestination,
  RecoveryObservationPayload,
  RecoveryStay,
} from "../../../../services/ipd-ot-recovery.service.ts";

/**
 * BR-08.4: the recovery room screens. The modified Aldrete score mirrors the
 * backend's `ipd-ot-recovery.ts`; the server works out the total and enforces
 * the threshold, these only guide the form.
 */

export const ALDRETE_ITEMS = [
  {
    key: "activity",
    label: "Activity",
    levels: ["Unable to move any limb", "Moves two limbs on command", "Moves all four limbs on command"],
  },
  {
    key: "respiration",
    label: "Respiration",
    levels: ["Apnoeic", "Dyspnoea or limited breathing", "Breathes deeply and coughs freely"],
  },
  {
    key: "circulation",
    label: "Circulation",
    levels: [
      "BP differs 50% or more from the pre-anaesthetic level",
      "BP within 20-49% of the pre-anaesthetic level",
      "BP within 20% of the pre-anaesthetic level",
    ],
  },
  {
    key: "consciousness",
    label: "Consciousness",
    levels: ["Not responding", "Arousable on calling", "Fully awake"],
  },
  {
    key: "oxygenation",
    label: "Oxygen saturation",
    levels: ["SpO2 below 90% even with oxygen", "Needs oxygen to keep SpO2 above 90%", "SpO2 above 92% on room air"],
  },
] as const;

export type AldreteKey = (typeof ALDRETE_ITEMS)[number]["key"];

export const ALDRETE_DISCHARGE_MIN = 9;
export const RECOVERY_OVERRIDE_MIN_LENGTH = 10;

export const DESTINATION_LABELS: Record<RecoveryDestination, string> = {
  Ward: "Back to the ward",
  HDU: "High dependency unit",
  ICU: "Intensive care",
};

export interface ObservationForm {
  systolic: string;
  diastolic: string;
  pulse: string;
  spo2: string;
  respiratoryRate: string;
  temperature: string;
  painScore: string;
  nausea: boolean;
  scores: Record<AldreteKey, number | null>;
  notes: string;
}

export const emptyObservationForm = (): ObservationForm => ({
  systolic: "",
  diastolic: "",
  pulse: "",
  spo2: "",
  respiratoryRate: "",
  temperature: "",
  painScore: "",
  nausea: false,
  scores: { activity: null, respiration: null, circulation: null, consciousness: null, oxygenation: null },
  notes: "",
});

/** The total so far, or null until every item is scored. */
export function formAldreteTotal(form: ObservationForm): number | null {
  let total = 0;
  for (const item of ALDRETE_ITEMS) {
    const value = form.scores[item.key];
    if (value === null) return null;
    total += value;
  }
  return total;
}

const VITAL_RANGES: { key: keyof ObservationForm; label: string; min: number; max: number; decimals?: boolean }[] = [
  { key: "systolic", label: "Systolic BP", min: 40, max: 300 },
  { key: "diastolic", label: "Diastolic BP", min: 20, max: 200 },
  { key: "pulse", label: "Pulse", min: 20, max: 250 },
  { key: "spo2", label: "SpO2", min: 0, max: 100 },
  { key: "respiratoryRate", label: "Respiratory rate", min: 0, max: 80 },
  { key: "temperature", label: "Temperature", min: 80, max: 115, decimals: true },
  { key: "painScore", label: "Pain score", min: 0, max: 10 },
];

/** Problems with the form, keyed by field; empty when it can be sent. */
export function observationErrors(form: ObservationForm): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const range of VITAL_RANGES) {
    const raw = String(form[range.key] ?? "").trim();
    if (!raw) continue;
    const value = Number(raw);
    const wrongKind = range.decimals ? !Number.isFinite(value) : !Number.isInteger(value);
    if (wrongKind || value < range.min || value > range.max) {
      errors[range.key] = `${range.label} must be ${range.decimals ? "" : "a whole number "}between ${range.min} and ${range.max}`;
    }
  }
  if (!errors.systolic && !errors.diastolic && form.systolic.trim() && form.diastolic.trim()) {
    if (Number(form.diastolic) >= Number(form.systolic)) errors.diastolic = "Diastolic must be lower than systolic";
  }
  const missing = ALDRETE_ITEMS.filter((item) => form.scores[item.key] === null);
  if (missing.length > 0) {
    errors.aldrete = `Score ${missing.map((item) => item.label.toLowerCase()).join(", ")}`;
  }
  return errors;
}

/** The request body. Call only when `observationErrors` is empty. */
export function observationPayload(form: ObservationForm): RecoveryObservationPayload {
  const number = (raw: string) => (raw.trim() ? Number(raw) : undefined);
  const payload: RecoveryObservationPayload = {
    activity: form.scores.activity ?? 0,
    respiration: form.scores.respiration ?? 0,
    circulation: form.scores.circulation ?? 0,
    consciousness: form.scores.consciousness ?? 0,
    oxygenation: form.scores.oxygenation ?? 0,
    nausea: form.nausea,
  };
  const vitals = {
    systolic: number(form.systolic),
    diastolic: number(form.diastolic),
    pulse: number(form.pulse),
    spo2: number(form.spo2),
    respiratoryRate: number(form.respiratoryRate),
    temperature: number(form.temperature),
    painScore: number(form.painScore),
  };
  for (const [key, value] of Object.entries(vitals)) {
    if (value !== undefined) (payload as unknown as Record<string, number>)[key] = value;
  }
  if (form.notes.trim()) payload.notes = form.notes.trim();
  return payload;
}

/** Whether leaving recovery now needs a written reason. */
export const dischargeNeedsReason = (stay: Pick<RecoveryStay, "latestAldrete">) =>
  stay.latestAldrete === null || stay.latestAldrete < ALDRETE_DISCHARGE_MIN;

/** Why the discharge form cannot be sent, or null. */
export function dischargeError(
  stay: Pick<RecoveryStay, "latestAldrete" | "observations">,
  overrideReason: string,
): string | null {
  if (stay.observations.length === 0) return "Record at least one set of observations first.";
  if (dischargeNeedsReason(stay) && overrideReason.trim().length < RECOVERY_OVERRIDE_MIN_LENGTH) {
    return `The Aldrete score is ${stay.latestAldrete}, below ${ALDRETE_DISCHARGE_MIN}. Say why the patient leaves anyway (at least ${RECOVERY_OVERRIDE_MIN_LENGTH} characters).`;
  }
  return null;
}

export type ScoreTone = "good" | "watch" | "poor" | "none";

export function aldreteTone(score: number | null): ScoreTone {
  if (score === null) return "none";
  if (score >= ALDRETE_DISCHARGE_MIN) return "good";
  if (score >= 7) return "watch";
  return "poor";
}

export const ALDRETE_TONE_CLASS: Record<ScoreTone, string> = {
  good: "border-emerald-200 bg-emerald-500/10 text-emerald-700 dark:border-emerald-900 dark:text-emerald-400",
  watch: "border-amber-200 bg-amber-500/10 text-amber-700 dark:border-amber-900 dark:text-amber-400",
  poor: "border-rose-200 bg-rose-500/10 text-rose-700 dark:border-rose-900 dark:text-rose-400",
  none: "border-gray-300 bg-gray-500/10 text-gray-600 dark:border-zinc-700 dark:text-zinc-400",
};

/** "45 min", "1 h 05 min". */
export function formatStay(minutes: number): string {
  const safe = Math.max(0, Math.floor(minutes));
  if (safe < 60) return `${safe} min`;
  const hours = Math.floor(safe / 60);
  const rest = safe % 60;
  return `${hours} h ${String(rest).padStart(2, "0")} min`;
}

/** "120/80", "120/-", or "-" when neither was taken. */
export function bloodPressure(observation: { systolic: number | null; diastolic: number | null }): string {
  if (observation.systolic === null && observation.diastolic === null) return "-";
  return `${observation.systolic ?? "-"}/${observation.diastolic ?? "-"}`;
}

/** Patients overdue for an observation first, then the soonest due. */
export function sortBoard(stays: RecoveryStay[]): RecoveryStay[] {
  return [...stays].sort((a, b) => {
    if (a.observationOverdue !== b.observationOverdue) return a.observationOverdue ? -1 : 1;
    return (a.nextObservationDue ?? "").localeCompare(b.nextObservationDue ?? "");
  });
}
