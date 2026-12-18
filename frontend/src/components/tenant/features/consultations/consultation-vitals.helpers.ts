import { z } from "zod";
import type {
  AppointmentQueueVitalsSummary,
  UpsertAppointmentVitalsPayload,
} from "@/services/appointments.service";
import type { ConsultationVitalsRecord } from "./consultation-records";

export interface VitalRange {
  label: string;
  unit: string;
  normal: [number, number];
  warning: [number, number];
}

export type VitalStatus = "normal" | "warning" | "critical" | "none";

export interface VitalsValidationIssue {
  type: "impossible" | "unlikely";
  field: "bp" | "pulse" | "temp" | "spo2" | "rr" | "weight" | "height";
  message: string;
}

export interface ClinicalAlert {
  severity: "critical" | "warning" | "info";
  title: string;
  message: string;
  icon:
    | "siren"
    | "shield-alert"
    | "alert-triangle"
    | "lightbulb"
    | "info";
}

export interface ConsultationVitalsTemplate {
  id: string;
  label: string;
  description: string;
  icon:
    | "check-circle"
    | "activity"
    | "clipboard-list"
    | "heart"
    | "thermometer"
    | "sparkles";
  colorClassName: string;
  values: {
    systolic: string;
    diastolic: string;
    pulse: string;
    temp: string;
    spo2: string;
    weight: string;
    height: string;
    respiratoryRate: string;
    painScore: number;
  };
}

export interface SmartVitalsFormValues {
  systolic: string;
  diastolic: string;
  pulse: string;
  temp: string;
  spo2: string;
  respiratoryRate: string;
  weight: string;
  height: string;
  painScore: number;
  notes: string;
}

export interface SmartVitalsMeasurements {
  systolic: number;
  diastolic: number;
  pulse: number;
  temp: number;
  spo2: number;
  respiratoryRate: number;
  weight: number;
  height: number;
}

export interface SmartVitalsBmiResult {
  value: string | null;
  category: "Underweight" | "Normal" | "Overweight" | "Obese" | null;
  colorClassName: string;
}

export interface ParsedQuickVitalsInput {
  systolic?: string;
  diastolic?: string;
  pulse?: string;
  temp?: string;
  spo2?: string;
  respiratoryRate?: string;
  weight?: string;
  height?: string;
  painScore?: number;
  fieldsFound: string[];
}

export const vitalRanges: Record<string, VitalRange> = {
  systolic: {
    label: "Systolic",
    unit: "mmHg",
    normal: [90, 120],
    warning: [80, 140],
  },
  diastolic: {
    label: "Diastolic",
    unit: "mmHg",
    normal: [60, 80],
    warning: [50, 90],
  },
  pulse: {
    label: "Pulse",
    unit: "bpm",
    normal: [60, 100],
    warning: [50, 110],
  },
  temp: {
    label: "Temperature",
    unit: "F",
    normal: [97.0, 99.0],
    warning: [96.0, 100.4],
  },
  spo2: {
    label: "SpO2",
    unit: "%",
    normal: [95, 100],
    warning: [90, 100],
  },
  respiratoryRate: {
    label: "Resp Rate",
    unit: "/min",
    normal: [12, 20],
    warning: [10, 25],
  },
};

export const vitalStatusStyles: Record<
  VitalStatus,
  { bg: string; border: string; text: string; dot: string }
> = {
  normal: {
    bg: "bg-green-50 dark:bg-green-900/20",
    border: "border-green-200 dark:border-green-800",
    text: "text-green-600 dark:text-green-400",
    dot: "bg-green-500",
  },
  warning: {
    bg: "bg-amber-50 dark:bg-amber-900/20",
    border: "border-amber-200 dark:border-amber-800",
    text: "text-amber-600 dark:text-amber-400",
    dot: "bg-amber-500",
  },
  critical: {
    bg: "bg-red-50 dark:bg-red-900/20",
    border: "border-red-200 dark:border-red-800",
    text: "text-red-600 dark:text-red-400",
    dot: "bg-red-500",
  },
  none: {
    bg: "",
    border: "border-gray-200 dark:border-zinc-800",
    text: "text-gray-500 dark:text-zinc-400",
    dot: "bg-gray-300 dark:bg-zinc-600",
  },
};

export const quickVitalsTemplates: ConsultationVitalsTemplate[] = [
  {
    id: "normal-adult",
    label: "Normal Adult",
    description: "Healthy adult baseline vitals",
    icon: "check-circle",
    colorClassName: "text-green-500",
    values: {
      systolic: "118",
      diastolic: "76",
      pulse: "72",
      temp: "98.4",
      spo2: "98",
      weight: "",
      height: "",
      respiratoryRate: "16",
      painScore: 0,
    },
  },
  {
    id: "hypertensive",
    label: "Hypertensive Patient",
    description: "Typical controlled hypertension",
    icon: "activity",
    colorClassName: "text-amber-500",
    values: {
      systolic: "138",
      diastolic: "88",
      pulse: "78",
      temp: "98.6",
      spo2: "97",
      weight: "",
      height: "",
      respiratoryRate: "17",
      painScore: 0,
    },
  },
  {
    id: "post-op",
    label: "Post-Operative",
    description: "Standard post-surgery vitals",
    icon: "clipboard-list",
    colorClassName: "text-blue-500",
    values: {
      systolic: "125",
      diastolic: "80",
      pulse: "85",
      temp: "99.2",
      spo2: "96",
      weight: "",
      height: "",
      respiratoryRate: "18",
      painScore: 4,
    },
  },
  {
    id: "elderly",
    label: "Elderly (65+)",
    description: "Geriatric baseline vitals",
    icon: "heart",
    colorClassName: "text-purple-500",
    values: {
      systolic: "135",
      diastolic: "82",
      pulse: "68",
      temp: "97.8",
      spo2: "95",
      weight: "",
      height: "",
      respiratoryRate: "18",
      painScore: 2,
    },
  },
  {
    id: "febrile",
    label: "Febrile Patient",
    description: "Patient presenting with fever",
    icon: "thermometer",
    colorClassName: "text-red-500",
    values: {
      systolic: "110",
      diastolic: "70",
      pulse: "102",
      temp: "101.8",
      spo2: "96",
      weight: "",
      height: "",
      respiratoryRate: "22",
      painScore: 3,
    },
  },
  {
    id: "pediatric",
    label: "Pediatric (5-12y)",
    description: "Normal child vitals",
    icon: "sparkles",
    colorClassName: "text-pink-500",
    values: {
      systolic: "100",
      diastolic: "65",
      pulse: "90",
      temp: "98.6",
      spo2: "99",
      weight: "",
      height: "",
      respiratoryRate: "22",
      painScore: 0,
    },
  },
];

export const quickVitalsInputPresets = [
  {
    label: "Normal",
    text: "120/80 72 98.6 98 16",
    description: "All normal vitals",
  },
  {
    label: "Hypertensive",
    text: "bp 150/95 p 82 t 98.4 spo2 97 rr 18",
    description: "High BP",
  },
  {
    label: "Febrile",
    text: "bp 110/70 p 105 t 102 spo2 96 rr 22",
    description: "Fever",
  },
  {
    label: "Low SpO2",
    text: "bp 115/75 p 88 t 98.2 spo2 89 rr 26",
    description: "Hypoxia",
  },
  {
    label: "Shock",
    text: "bp 85/55 p 120 t 97 spo2 91 rr 28",
    description: "Hypotension",
  },
] as const;

export const adultReferenceRanges = [
  { label: "BP", range: "90-120 / 60-80 mmHg" },
  { label: "Pulse", range: "60-100 bpm" },
  { label: "Temp", range: "97.0-99.0 F" },
  { label: "SpO2", range: "95-100%" },
  { label: "RR", range: "12-20 /min" },
  { label: "Pain", range: "0-3 mild / 4-6 mod / 7-10 severe" },
] as const;

function toNumber(value: string | number | null | undefined): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }

  if (!value) {
    return 0;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function parseBloodPressure(
  bp: string | null | undefined,
): { systolic: string; diastolic: string } {
  if (!bp) {
    return { systolic: "", diastolic: "" };
  }

  const [systolic, diastolic] = bp.split("/").map((part) => part.trim());
  return {
    systolic: systolic || "",
    diastolic: diastolic || "",
  };
}

export function getSmartVitalsMeasurements(
  values: SmartVitalsFormValues,
): SmartVitalsMeasurements {
  return {
    systolic: toNumber(values.systolic),
    diastolic: toNumber(values.diastolic),
    pulse: toNumber(values.pulse),
    temp: toNumber(values.temp),
    spo2: toNumber(values.spo2),
    respiratoryRate: toNumber(values.respiratoryRate),
    weight: toNumber(values.weight),
    height: toNumber(values.height),
  };
}

export function parseQuickVitalsInput(text: string): ParsedQuickVitalsInput {
  const result: ParsedQuickVitalsInput = { fieldsFound: [] };
  if (!text.trim()) {
    return result;
  }

  const cleaned = text.trim().toLowerCase();
  const labelPatterns: Array<{
    keys: RegExp;
    handler: () => void;
  }> = [
    {
      keys: /(?:^|\s)(?:bp|blood\s*pressure)\s+(\d{2,3})\s*\/\s*(\d{2,3})/i,
      handler: () => {
        const match = cleaned.match(
          /(?:bp|blood\s*pressure)\s+(\d{2,3})\s*\/\s*(\d{2,3})/,
        );
        if (match) {
          result.systolic = match[1];
          result.diastolic = match[2];
          result.fieldsFound.push("BP");
        }
      },
    },
    {
      keys: /(?:^|\s)(?:p|pulse|hr|heart\s*rate)\s+(\d{2,3})(?:\s|$)/i,
      handler: () => {
        const match = cleaned.match(
          /(?:p|pulse|hr|heart\s*rate)\s+(\d{2,3})(?:\s|$)/,
        );
        if (match) {
          result.pulse = match[1];
          result.fieldsFound.push("Pulse");
        }
      },
    },
    {
      keys: /(?:^|\s)(?:t|temp|temperature)\s+(\d{2,3}\.?\d*)(?:\s|$)/i,
      handler: () => {
        const match = cleaned.match(
          /(?:t|temp|temperature)\s+(\d{2,3}\.?\d*)(?:\s|$)/,
        );
        if (match) {
          result.temp = match[1];
          result.fieldsFound.push("Temp");
        }
      },
    },
    {
      keys: /(?:^|\s)(?:spo2|sp|o2|sat|oxygen)\s+(\d{2,3})(?:\s|$)/i,
      handler: () => {
        const match = cleaned.match(
          /(?:spo2|sp|o2|sat|oxygen)\s+(\d{2,3})(?:\s|$)/,
        );
        if (match) {
          result.spo2 = match[1];
          result.fieldsFound.push("SpO2");
        }
      },
    },
    {
      keys: /(?:^|\s)(?:rr|resp|respiratory)\s+(\d{1,2})(?:\s|$)/i,
      handler: () => {
        const match = cleaned.match(
          /(?:rr|resp|respiratory)\s+(\d{1,2})(?:\s|$)/,
        );
        if (match) {
          result.respiratoryRate = match[1];
          result.fieldsFound.push("RR");
        }
      },
    },
    {
      keys: /(?:^|\s)(?:wt|weight|w)\s+(\d{2,3}\.?\d*)(?:\s|$)/i,
      handler: () => {
        const match = cleaned.match(
          /(?:wt|weight|w)\s+(\d{2,3}\.?\d*)(?:\s|$)/,
        );
        if (match) {
          result.weight = match[1];
          result.fieldsFound.push("Weight");
        }
      },
    },
    {
      keys: /(?:^|\s)(?:ht|height|h)\s+(\d{2,3})(?:\s|$)/i,
      handler: () => {
        const match = cleaned.match(
          /(?:ht|height|h)\s+(\d{2,3})(?:\s|$)/,
        );
        if (match) {
          result.height = match[1];
          result.fieldsFound.push("Height");
        }
      },
    },
    {
      keys: /(?:^|\s)(?:pain|ps)\s+(\d{1,2})(?:\s|$)/i,
      handler: () => {
        const match = cleaned.match(/(?:pain|ps)\s+(\d{1,2})(?:\s|$)/);
        if (match) {
          result.painScore = Math.min(10, Number(match[1]));
          result.fieldsFound.push("Pain");
        }
      },
    },
  ];

  const hasLabels =
    /(?:^|\s)(?:bp|p|pulse|hr|t|temp|spo2|sp|o2|sat|rr|resp|wt|weight|ht|height|pain|ps|blood\s*pressure|heart\s*rate|temperature|oxygen|respiratory)\s+\d/i.test(
      text,
    );

  if (hasLabels) {
    for (const pattern of labelPatterns) {
      if (pattern.keys.test(text)) {
        pattern.handler();
      }
    }

    if (!result.systolic) {
      const bpMatch = text.match(/(\d{2,3})\s*\/\s*(\d{2,3})/);
      if (bpMatch) {
        result.systolic = bpMatch[1];
        result.diastolic = bpMatch[2];
        result.fieldsFound.push("BP");
      }
    }

    return result;
  }

  const tokens = text.trim().split(/\s+/);
  const numberTokens: string[] = [];

  for (const token of tokens) {
    if (/^\d{2,3}\s*\/\s*\d{2,3}$/.test(token)) {
      const [systolic, diastolic] = token.split("/");
      result.systolic = systolic.trim();
      result.diastolic = diastolic.trim();
      result.fieldsFound.push("BP");
    } else if (/^\d+\.?\d*$/.test(token)) {
      numberTokens.push(token);
    }
  }

  const positionalFields: Array<{
    field: string;
    key: keyof ParsedQuickVitalsInput;
    check: (value: number) => boolean;
  }> = [
    { field: "Pulse", key: "pulse", check: (value) => value >= 20 && value <= 250 },
    {
      field: "Temp",
      key: "temp",
      check: (value) => (value >= 85 && value <= 110) || (value >= 35 && value <= 43),
    },
    { field: "SpO2", key: "spo2", check: (value) => value >= 50 && value <= 100 },
    { field: "RR", key: "respiratoryRate", check: (value) => value >= 4 && value <= 60 },
    { field: "Weight", key: "weight", check: (value) => value >= 1 && value <= 300 },
    { field: "Height", key: "height", check: (value) => value >= 30 && value <= 250 },
  ];

  const usedIndices = new Set<number>();

  for (const positionalField of positionalFields) {
    for (let index = 0; index < numberTokens.length; index += 1) {
      if (usedIndices.has(index)) {
        continue;
      }
      const value = Number(numberTokens[index]);
      if (positionalField.check(value)) {
        result[positionalField.key] = numberTokens[index] as never;
        result.fieldsFound.push(positionalField.field);
        usedIndices.add(index);
        break;
      }
    }
  }

  if (result.fieldsFound.length <= 1 && numberTokens.length > 0) {
    const assignOrder: Array<keyof ParsedQuickVitalsInput> = [
      "pulse",
      "temp",
      "spo2",
      "respiratoryRate",
    ];
    const fieldLabels = ["Pulse", "Temp", "SpO2", "RR"];
    numberTokens.forEach((token, index) => {
      if (index < assignOrder.length) {
        result[assignOrder[index]] = token as never;
        result.fieldsFound.push(fieldLabels[index]);
      }
    });
  }

  return result;
}

export function getVitalStatus(key: string, value: number): VitalStatus {
  if (!value || value === 0) {
    return "none";
  }

  const range = vitalRanges[key];
  if (!range) {
    return "none";
  }

  if (value >= range.normal[0] && value <= range.normal[1]) {
    return "normal";
  }

  if (value >= range.warning[0] && value <= range.warning[1]) {
    return "warning";
  }

  return "critical";
}

export function validateVitals(
  systolic: number,
  diastolic: number,
  pulse: number,
  temp: number,
  spo2: number,
  respiratoryRate: number,
  weight: number,
  height: number,
): VitalsValidationIssue[] {
  const issues: VitalsValidationIssue[] = [];

  if (systolic > 0 && diastolic > 0 && systolic <= diastolic) {
    issues.push({
      type: "impossible",
      field: "bp",
      message: "Systolic cannot be less than or equal to diastolic.",
    });
  }
  if (systolic > 300) {
    issues.push({
      type: "impossible",
      field: "bp",
      message: "Systolic above 300 mmHg is implausible.",
    });
  }
  if (diastolic > 200) {
    issues.push({
      type: "impossible",
      field: "bp",
      message: "Diastolic above 200 mmHg is implausible.",
    });
  }
  if (pulse > 0 && pulse > 220) {
    issues.push({
      type: "impossible",
      field: "pulse",
      message: "Pulse above 220 bpm exceeds maximum heart rate.",
    });
  }
  if (pulse > 0 && pulse < 20) {
    issues.push({
      type: "unlikely",
      field: "pulse",
      message: "Pulse below 20 bpm is extremely low. Please verify.",
    });
  }
  if (temp > 0 && temp > 110) {
    issues.push({
      type: "impossible",
      field: "temp",
      message: "Temperature above 110 F is implausible.",
    });
  }
  if (temp > 0 && temp < 85) {
    issues.push({
      type: "impossible",
      field: "temp",
      message: "Temperature below 85 F is implausible.",
    });
  }
  if (spo2 > 100) {
    issues.push({
      type: "impossible",
      field: "spo2",
      message: "SpO2 cannot exceed 100%.",
    });
  }
  if (respiratoryRate > 0 && respiratoryRate > 60) {
    issues.push({
      type: "unlikely",
      field: "rr",
      message: "Respiratory rate above 60 looks incorrect. Please verify.",
    });
  }
  if (weight > 0 && weight > 300) {
    issues.push({
      type: "unlikely",
      field: "weight",
      message: "Weight above 300 kg seems incorrect.",
    });
  }
  if (height > 0 && (height < 40 || height > 250)) {
    issues.push({
      type: "unlikely",
      field: "height",
      message: "Height outside 40-250 cm should be verified.",
    });
  }

  return issues;
}

export function getVitalsValidationIssuesFromFormValues(
  values: SmartVitalsFormValues,
): VitalsValidationIssue[] {
  const measurements = getSmartVitalsMeasurements(values);
  return validateVitals(
    measurements.systolic,
    measurements.diastolic,
    measurements.pulse,
    measurements.temp,
    measurements.spo2,
    measurements.respiratoryRate,
    measurements.weight,
    measurements.height,
  );
}

export function hasImpossibleValidationIssues(
  issues: VitalsValidationIssue[],
): boolean {
  return issues.some((issue) => issue.type === "impossible");
}

export function getClinicalAlerts(
  systolic: number,
  diastolic: number,
  pulse: number,
  temp: number,
  spo2: number,
  respiratoryRate: number,
  painScore: number,
): ClinicalAlert[] {
  const alerts: ClinicalAlert[] = [];

  if (systolic >= 180 || diastolic >= 120) {
    alerts.push({
      severity: "critical",
      title: "Hypertensive Crisis",
      message:
        "BP is at or above 180/120. Immediate physician attention is required.",
      icon: "siren",
    });
  }

  if (systolic > 0 && systolic < 90 && pulse > 100) {
    alerts.push({
      severity: "critical",
      title: "Possible Shock",
      message:
        "Low blood pressure with tachycardia may indicate shock. Escalate urgently.",
      icon: "siren",
    });
  }

  const sirsCount = [
    temp > 100.4 || temp < 96.8,
    pulse > 90,
    respiratoryRate > 20,
  ].filter(Boolean).length;
  if (sirsCount >= 2) {
    alerts.push({
      severity: "critical",
      title: "SIRS / Sepsis Screen Positive",
      message:
        "Two or more SIRS criteria are present. Consider sepsis workup and urgent review.",
      icon: "shield-alert",
    });
  }

  if (spo2 > 0 && spo2 < 90 && respiratoryRate > 25) {
    alerts.push({
      severity: "critical",
      title: "Respiratory Distress",
      message:
        "Low oxygen saturation with increased respiratory rate suggests respiratory distress.",
      icon: "siren",
    });
  }

  if (pulse > 0 && pulse < 50 && systolic > 0 && systolic < 100) {
    alerts.push({
      severity: "critical",
      title: "Symptomatic Bradycardia Risk",
      message:
        "Low pulse with low blood pressure may indicate symptomatic bradycardia.",
      icon: "shield-alert",
    });
  }

  if (pulse > 100 && temp > 100.4) {
    alerts.push({
      severity: "warning",
      title: "Tachycardia with Fever",
      message:
        "Elevated heart rate may be compensatory to fever. Rule out infection.",
      icon: "alert-triangle",
    });
  }

  if (systolic >= 140 && systolic < 180 && diastolic >= 90 && diastolic < 120) {
    alerts.push({
      severity: "warning",
      title: "Stage 2 Hypertension",
      message:
        "Blood pressure is in the stage 2 range. Review anti-hypertensive control.",
      icon: "alert-triangle",
    });
  }

  if (spo2 > 0 && spo2 < 92 && respiratoryRate <= 25) {
    alerts.push({
      severity: "warning",
      title: "Hypoxemia",
      message:
        "SpO2 below 92% requires close monitoring and consideration of oxygen support.",
      icon: "alert-triangle",
    });
  }

  if (painScore >= 7 && (pulse > 100 || systolic > 140)) {
    alerts.push({
      severity: "warning",
      title: "Pain-Related Vital Elevation",
      message:
        "Severe pain may be contributing to elevated vitals. Consider analgesia before retaking.",
      icon: "lightbulb",
    });
  }

  if (systolic > 0 && diastolic > 0) {
    const pulsePressure = systolic - diastolic;
    if (pulsePressure > 60) {
      alerts.push({
        severity: "info",
        title: "Wide Pulse Pressure",
        message:
          `Pulse pressure is ${pulsePressure} mmHg. Correlate clinically if persistent.`,
        icon: "info",
      });
    }
    if (pulsePressure > 0 && pulsePressure < 25) {
      alerts.push({
        severity: "info",
        title: "Narrow Pulse Pressure",
        message:
          `Pulse pressure is ${pulsePressure} mmHg. Correlate clinically if symptomatic.`,
        icon: "info",
      });
    }
  }

  return alerts;
}

export function calculateNEWS2(
  systolic: number,
  pulse: number,
  temp: number,
  spo2: number,
  respiratoryRate: number,
  isOnSupplementalO2 = false,
): { score: number; risk: "Low" | "Medium" | "High"; colorClassName: string } | null {
  if (!systolic || !pulse || !temp || !spo2 || !respiratoryRate) {
    return null;
  }

  let score = 0;
  score += getNews2Param("rr", respiratoryRate);
  score += getNews2Param("spo2", spo2);
  score += getNews2Param("sys", systolic);
  score += getNews2Param("pulse", pulse);
  score += getNews2Param("temp", temp);

  if (isOnSupplementalO2) {
    score += 2;
  }

  if (score <= 4) {
    return {
      score,
      risk: "Low",
      colorClassName: "text-green-600 dark:text-green-400",
    };
  }

  if (score <= 6) {
    return {
      score,
      risk: "Medium",
      colorClassName: "text-amber-600 dark:text-amber-400",
    };
  }

  return {
    score,
    risk: "High",
    colorClassName: "text-red-600 dark:text-red-400",
  };
}

export function getNews2Param(type: string, value: number): number {
  if (!value) {
    return 0;
  }

  switch (type) {
    case "rr":
      if (value <= 8) return 3;
      if (value <= 11) return 1;
      if (value <= 20) return 0;
      if (value <= 24) return 2;
      return 3;
    case "spo2":
      if (value <= 91) return 3;
      if (value <= 93) return 2;
      if (value <= 95) return 1;
      return 0;
    case "sys":
      if (value <= 90) return 3;
      if (value <= 100) return 2;
      if (value <= 110) return 1;
      if (value <= 219) return 0;
      return 3;
    case "pulse":
      if (value <= 40) return 3;
      if (value <= 50) return 1;
      if (value <= 90) return 0;
      if (value <= 110) return 1;
      if (value <= 130) return 2;
      return 3;
    case "temp":
      if (value <= 95.0) return 3;
      if (value <= 96.8) return 1;
      if (value <= 100.4) return 0;
      if (value <= 102.2) return 1;
      return 2;
    default:
      return 0;
  }
}

export function calculateBmi(
  weight: number,
  height: number,
): SmartVitalsBmiResult {
  if (!weight || !height) {
    return { value: null, category: null, colorClassName: "" };
  }

  const bmi = (weight / ((height / 100) ** 2)).toFixed(1);
  const bmiNumber = Number(bmi);

  if (bmiNumber < 18.5) {
    return {
      value: bmi,
      category: "Underweight",
      colorClassName: "text-amber-600 dark:text-amber-400",
    };
  }

  if (bmiNumber < 25) {
    return {
      value: bmi,
      category: "Normal",
      colorClassName: "text-green-600 dark:text-green-400",
    };
  }

  if (bmiNumber < 30) {
    return {
      value: bmi,
      category: "Overweight",
      colorClassName: "text-amber-600 dark:text-amber-400",
    };
  }

  return {
    value: bmi,
    category: "Obese",
    colorClassName: "text-red-600 dark:text-red-400",
  };
}

export function toSmartVitalsFormValues(
  vitals?: Partial<ConsultationVitalsRecord> | null,
): SmartVitalsFormValues {
  const { systolic, diastolic } = parseBloodPressure(vitals?.bp);
  return {
    systolic,
    diastolic,
    pulse: vitals?.pulse ? String(vitals.pulse) : "",
    temp: vitals?.temp ? String(vitals.temp) : "",
    spo2: vitals?.spo2 ? String(vitals.spo2) : "",
    respiratoryRate: vitals?.respiratoryRate
      ? String(vitals.respiratoryRate)
      : "",
    weight: vitals?.weight ? String(vitals.weight) : "",
    height: vitals?.height ? String(vitals.height) : "",
    painScore: vitals?.painScore ?? 0,
    notes: vitals?.notes ?? "",
  };
}

export function buildVitalsPayload(
  values: SmartVitalsFormValues,
): UpsertAppointmentVitalsPayload {
  const measurements = getSmartVitalsMeasurements(values);
  return {
    bp:
      values.systolic.trim() && values.diastolic.trim()
        ? `${values.systolic.trim()}/${values.diastolic.trim()}`
        : "",
    pulse: measurements.pulse,
    temp: measurements.temp,
    spo2: measurements.spo2,
    weight: measurements.weight,
    height: measurements.height,
    respiratoryRate: measurements.respiratoryRate,
    painScore: values.painScore,
    notes: values.notes.trim() || undefined,
  };
}

export function mapVitalsSummaryToConsultationVitals(
  vitals: AppointmentQueueVitalsSummary | null | undefined,
): ConsultationVitalsRecord | null {
  if (!vitals) {
    return null;
  }

  return {
    bp: vitals.bp,
    pulse: vitals.pulse,
    temp: vitals.temp,
    spo2: vitals.spo2,
    weight: vitals.weight,
    height: vitals.height,
    respiratoryRate: vitals.respiratoryRate,
    painScore: vitals.painScore,
    notes: vitals.notes || undefined,
    recordedBy: vitals.recordedBy || undefined,
    recordedAt: vitals.recordedAt,
  };
}

const smartVitalsFieldSchema = z.string().trim().max(32);

export const smartVitalsSchema = z
  .object({
    systolic: smartVitalsFieldSchema,
    diastolic: smartVitalsFieldSchema,
    pulse: smartVitalsFieldSchema,
    temp: smartVitalsFieldSchema,
    spo2: smartVitalsFieldSchema,
    respiratoryRate: smartVitalsFieldSchema,
    weight: smartVitalsFieldSchema,
    height: smartVitalsFieldSchema,
    painScore: z.number().int().min(0).max(10),
    notes: z.string().max(2000),
  })
  .superRefine((values, ctx) => {
    const issues = getVitalsValidationIssuesFromFormValues(values);
    for (const issue of issues) {
      if (issue.type !== "impossible") {
        continue;
      }

      if (issue.field === "bp") {
        ctx.addIssue({
          code: "custom",
          path: ["systolic"],
          message: issue.message,
        });
        ctx.addIssue({
          code: "custom",
          path: ["diastolic"],
          message: issue.message,
        });
        continue;
      }

      const path =
        issue.field === "rr" ? "respiratoryRate" : issue.field;
      ctx.addIssue({
        code: "custom",
        path: [path],
        message: issue.message,
      });
    }
  });
