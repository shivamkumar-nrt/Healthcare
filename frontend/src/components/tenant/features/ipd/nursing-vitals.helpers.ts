import type {
  CreateVitalRecordDto,
  VitalRecordResponseDto,
} from "../../../../services/ipd-clinical.service";

/**
 * IPD vitals: no vital is mandatory (product decision 11-12-2026, after QA
 * 04-12-2026). A nurse records whatever was measured; a set needs at least one
 * measurement, and BP is both numbers or neither. The server applies the same
 * rules.
 */

export const CONSCIOUSNESS_LEVELS = ["Alert", "Confusion", "Voice", "Pain", "Unresponsive"] as const;
export const GLUCOSE_TYPES = ["Fasting", "Random", "After meal"] as const;

export interface VitalsForm {
  admissionId: string;
  bp: string;
  pulse: string;
  temp: string;
  spo2: string;
  rr: string;
  painScore: string;
  weight: string;
  bloodSugar: string;
  /** Empty means not assessed. */
  consciousness: string;
  onOxygen: boolean;
  oxygenFlow: string;
  glucoseType: string;
}

export const emptyVitalsForm: VitalsForm = {
  admissionId: "",
  bp: "",
  pulse: "",
  temp: "",
  spo2: "",
  rr: "",
  painScore: "",
  weight: "",
  bloodSugar: "",
  consciousness: "",
  onOxygen: false,
  oxygenFlow: "",
  glucoseType: "",
};

const NUMERIC_FIELDS: { key: keyof VitalsForm; label: string }[] = [
  { key: "pulse", label: "Pulse" },
  { key: "temp", label: "Temperature" },
  { key: "spo2", label: "SpO2" },
  { key: "rr", label: "Respiratory rate" },
  { key: "painScore", label: "Pain score" },
  { key: "weight", label: "Weight" },
  { key: "bloodSugar", label: "Blood sugar" },
  { key: "oxygenFlow", label: "Oxygen flow" },
];

const numberOrUndefined = (value: string) => (value.trim() ? Number(value.trim()) : undefined);

export type VitalsFormResult =
  | { ok: true; payload: CreateVitalRecordDto }
  | { ok: false; problem: string };

/** Turns the form into the request, or says what is wrong with it. */
export function vitalsFormPayload(form: VitalsForm): VitalsFormResult {
  if (!form.admissionId) return { ok: false, problem: "Select a patient." };

  let systolic: number | undefined;
  let diastolic: number | undefined;
  if (form.bp.trim()) {
    const match = /^(\d{2,3})\s*\/\s*(\d{2,3})$/.exec(form.bp.trim());
    if (!match) return { ok: false, problem: "Enter BP as systolic/diastolic, e.g. 120/80, or leave it empty." };
    systolic = Number(match[1]);
    diastolic = Number(match[2]);
    if (diastolic >= systolic) return { ok: false, problem: "Diastolic pressure must be lower than systolic." };
  }

  for (const { key, label } of NUMERIC_FIELDS) {
    const raw = String(form[key]).trim();
    if (raw && !Number.isFinite(Number(raw))) return { ok: false, problem: `${label} must be a number.` };
  }

  const bloodSugar = numberOrUndefined(form.bloodSugar);
  const payload: CreateVitalRecordDto = {
    systolic,
    diastolic,
    pulse: numberOrUndefined(form.pulse),
    temperature: numberOrUndefined(form.temp),
    spo2: numberOrUndefined(form.spo2),
    respiratoryRate: numberOrUndefined(form.rr),
    painScore: numberOrUndefined(form.painScore),
    weightKg: numberOrUndefined(form.weight),
    bloodSugar,
    glucoseType:
      bloodSugar !== undefined && form.glucoseType
        ? (form.glucoseType as CreateVitalRecordDto["glucoseType"])
        : undefined,
    consciousness: form.consciousness
      ? (form.consciousness as CreateVitalRecordDto["consciousness"])
      : undefined,
    onOxygen: form.onOxygen,
    oxygenFlowLpm: form.onOxygen ? numberOrUndefined(form.oxygenFlow) : undefined,
  };

  const measured = [
    payload.systolic,
    payload.pulse,
    payload.temperature,
    payload.spo2,
    payload.respiratoryRate,
    payload.painScore,
    payload.weightKg,
    payload.bloodSugar,
    payload.consciousness,
  ].some((value) => value !== undefined);
  if (!measured) return { ok: false, problem: "Record at least one vital sign." };

  return { ok: true, payload };
}

/** The systolic number of "120/80", or null when BP was not taken. */
export function systolicOf(bp: string | null): number | null {
  if (!bp) return null;
  const value = Number.parseInt(bp.split("/")[0], 10);
  return Number.isFinite(value) ? value : null;
}

type VitalsLine = Pick<VitalRecordResponseDto, "bp" | "pulse" | "spo2" | "temperature">;

/** "BP 120/80 · P 72 · SpO2 98%", leaving out what was not measured. */
export function vitalsSummary(v: VitalsLine): string {
  const parts = [
    v.bp ? `BP ${v.bp}` : null,
    v.pulse != null ? `P ${v.pulse}` : null,
    v.spo2 != null ? `SpO2 ${v.spo2}%` : null,
    v.temperature != null ? `T ${v.temperature}°F` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Other vitals only";
}

/** Low SpO2, fast pulse or high systolic, judged only on what was measured. */
export function isVitalsCritical(v: Pick<VitalRecordResponseDto, "bp" | "pulse" | "spo2">): boolean {
  const systolic = systolicOf(v.bp);
  return (v.spo2 != null && v.spo2 < 94) || (v.pulse != null && v.pulse > 100) || (systolic != null && systolic > 140);
}

/** High at 140/90 or more, elevated at 130/85 or more; null when BP was not taken. */
export function bpLevel(bp: string | null): "high" | "elevated" | "normal" | null {
  if (!bp) return null;
  const [systolic, diastolic] = bp.split("/").map((part) => Number.parseInt(part, 10));
  if (!Number.isFinite(systolic) || !Number.isFinite(diastolic)) return null;
  if (systolic >= 140 || diastolic >= 90) return "high";
  if (systolic >= 130 || diastolic >= 85) return "elevated";
  return "normal";
}
