"use client";

/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect */
// @ts-nocheck
import { useState, useEffect, useRef, useMemo } from "react";
import {
  Activity,
  Heart,
  Thermometer,
  Wind,
  Weight,
  Ruler,
  X,
  Save,
  AlertTriangle,
  CheckCircle2,
  Clock,
  User,
  Droplets,
  Brain,
  Info,
  Zap,
  TrendingUp,
  TrendingDown,
  Minus,
  History,
  Sparkles,
  ClipboardList,
  ShieldAlert,
  ArrowRight,
  RotateCcw,
  Lightbulb,
  Siren,
  ChevronDown,
  ChevronUp,
  CornerDownLeft,
  Keyboard,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import type { PreviousVitalsRecord } from "@/components/tenant/features/consultations/opd-live-data.helpers";
import { MODAL_HEADER_BAND_CLASS, MODAL_HEADER_CLOSE_CLASS } from "@/components/ui/dialog";
import { displayRef } from "@/lib/display-ref";

// ── Vital range config ──
interface VitalRange {
  label: string;
  unit: string;
  icon: any;
  normal: [number, number];
  warning: [number, number];
}

const vitalRanges: Record<string, VitalRange> = {
  systolic: { label: "Systolic", unit: "mmHg", icon: Activity, normal: [90, 120], warning: [80, 140] },
  diastolic: { label: "Diastolic", unit: "mmHg", icon: Activity, normal: [60, 80], warning: [50, 90] },
  pulse: { label: "Pulse", unit: "bpm", icon: Heart, normal: [60, 100], warning: [50, 110] },
  temp: { label: "Temperature", unit: "°F", icon: Thermometer, normal: [97.0, 99.0], warning: [96.0, 100.4] },
  spo2: { label: "SpO2", unit: "%", icon: Droplets, normal: [95, 100], warning: [90, 100] },
  respiratoryRate: { label: "Resp Rate", unit: "/min", icon: Wind, normal: [12, 20], warning: [10, 25] },
};

function getVitalStatus(key: string, value: number): "normal" | "warning" | "critical" | "none" {
  if (!value || value === 0) return "none";
  const range = vitalRanges[key];
  if (!range) return "none";
  if (value >= range.normal[0] && value <= range.normal[1]) return "normal";
  if (value >= range.warning[0] && value <= range.warning[1]) return "warning";
  return "critical";
}

const statusColors = {
  normal: { bg: "bg-green-50 dark:bg-green-900/20", border: "border-green-200 dark:border-green-800", text: "text-green-600 dark:text-green-400", dot: "bg-green-500" },
  warning: { bg: "bg-amber-50 dark:bg-amber-900/20", border: "border-amber-200 dark:border-amber-800", text: "text-amber-600 dark:text-amber-400", dot: "bg-amber-500" },
  critical: { bg: "bg-red-50 dark:bg-red-900/20", border: "border-red-200 dark:border-red-800", text: "text-red-600 dark:text-red-400", dot: "bg-red-500" },
  none: { bg: "", border: "border-gray-200 dark:border-zinc-800", text: "text-gray-500 dark:text-zinc-400", dot: "bg-gray-300 dark:bg-zinc-600" },
};

// ── Mock previous visit vitals (simulates pulling from patient history) ──
// ── Quick Templates ──
interface VitalsTemplate {
  id: string;
  label: string;
  description: string;
  icon: any;
  color: string;
  values: {
    systolic: string; diastolic: string; pulse: string; temp: string;
    spo2: string; weight: string; height: string; respiratoryRate: string; painScore: number;
  };
}

const quickTemplates: VitalsTemplate[] = [
  {
    id: "normal-adult",
    label: "Normal Adult",
    description: "Healthy adult baseline vitals",
    icon: CheckCircle2,
    color: "text-green-500",
    values: { systolic: "118", diastolic: "76", pulse: "72", temp: "98.4", spo2: "98", weight: "", height: "", respiratoryRate: "16", painScore: 0 },
  },
  {
    id: "hypertensive",
    label: "Hypertensive Patient",
    description: "Typical controlled hypertension",
    icon: Activity,
    color: "text-amber-500",
    values: { systolic: "138", diastolic: "88", pulse: "78", temp: "98.6", spo2: "97", weight: "", height: "", respiratoryRate: "17", painScore: 0 },
  },
  {
    id: "post-op",
    label: "Post-Operative",
    description: "Standard post-surgery vitals",
    icon: ClipboardList,
    color: "text-blue-500",
    values: { systolic: "125", diastolic: "80", pulse: "85", temp: "99.2", spo2: "96", weight: "", height: "", respiratoryRate: "18", painScore: 4 },
  },
  {
    id: "elderly",
    label: "Elderly (65+)",
    description: "Geriatric baseline vitals",
    icon: Heart,
    color: "text-purple-500",
    values: { systolic: "135", diastolic: "82", pulse: "68", temp: "97.8", spo2: "95", weight: "", height: "", respiratoryRate: "18", painScore: 2 },
  },
  {
    id: "febrile",
    label: "Febrile Patient",
    description: "Patient presenting with fever",
    icon: Thermometer,
    color: "text-red-500",
    values: { systolic: "110", diastolic: "70", pulse: "102", temp: "101.8", spo2: "96", weight: "", height: "", respiratoryRate: "22", painScore: 3 },
  },
  {
    id: "pediatric",
    label: "Pediatric (5-12y)",
    description: "Normal child vitals",
    icon: Sparkles,
    color: "text-pink-500",
    values: { systolic: "100", diastolic: "65", pulse: "90", temp: "98.6", spo2: "99", weight: "", height: "", respiratoryRate: "22", painScore: 0 },
  },
];

// ── Impossible/unlikely value validation ──
interface ValidationIssue {
  type: "impossible" | "unlikely";
  field: string;
  message: string;
}

function validateVitals(sys: number, dia: number, pulse: number, temp: number, spo2: number, rr: number, wt: number, ht: number): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (sys > 0 && dia > 0 && sys <= dia) issues.push({ type: "impossible", field: "bp", message: "Systolic cannot be ≤ Diastolic" });
  if (sys > 300) issues.push({ type: "impossible", field: "bp", message: "Systolic > 300 is implausible" });
  if (dia > 200) issues.push({ type: "impossible", field: "bp", message: "Diastolic > 200 is implausible" });
  if (pulse > 0 && pulse > 220) issues.push({ type: "impossible", field: "pulse", message: "Pulse > 220 exceeds max heart rate" });
  if (pulse > 0 && pulse < 20) issues.push({ type: "unlikely", field: "pulse", message: "Pulse < 20 is extremely low — verify" });
  if (temp > 0 && temp > 110) issues.push({ type: "impossible", field: "temp", message: "Temperature > 110°F is implausible" });
  if (temp > 0 && temp < 85) issues.push({ type: "impossible", field: "temp", message: "Temperature < 85°F is implausible" });
  if (spo2 > 100) issues.push({ type: "impossible", field: "spo2", message: "SpO2 cannot exceed 100%" });
  if (rr > 0 && rr > 60) issues.push({ type: "unlikely", field: "rr", message: "Resp Rate > 60 — verify reading" });
  if (wt > 0 && wt > 300) issues.push({ type: "unlikely", field: "weight", message: "Weight > 300kg seems incorrect" });
  if (ht > 0 && (ht < 40 || ht > 250)) issues.push({ type: "unlikely", field: "height", message: "Height outside 40-250cm — verify" });
  return issues;
}

// ── Clinical correlation alerts ──
interface ClinicalAlert {
  severity: "critical" | "warning" | "info";
  title: string;
  message: string;
  icon: any;
}

function getClinicalAlerts(sys: number, dia: number, pulse: number, temp: number, spo2: number, rr: number, painScore: number): ClinicalAlert[] {
  const alerts: ClinicalAlert[] = [];

  // Hypertensive crisis
  if (sys >= 180 || dia >= 120) {
    alerts.push({ severity: "critical", title: "Hypertensive Crisis", message: "BP ≥ 180/120 — Immediate physician attention required. Check for end-organ damage signs.", icon: Siren });
  }

  // Hypotensive shock risk
  if (sys > 0 && sys < 90 && pulse > 100) {
    alerts.push({ severity: "critical", title: "Possible Shock", message: "Low BP with tachycardia suggests hypovolemic or septic shock. Start IV access, notify physician.", icon: Siren });
  }

  // Sepsis screening (SIRS criteria)
  const sirsCount = [temp > 100.4 || temp < 96.8, pulse > 90, rr > 20].filter(Boolean).length;
  if (sirsCount >= 2) {
    alerts.push({ severity: "critical", title: "SIRS / Sepsis Screen Positive", message: `${sirsCount}/3 SIRS criteria met (Temp, HR, RR). Consider blood cultures and sepsis workup.`, icon: ShieldAlert });
  }

  // Respiratory distress
  if (spo2 > 0 && spo2 < 90 && rr > 25) {
    alerts.push({ severity: "critical", title: "Respiratory Distress", message: "SpO2 < 90% with elevated respiratory rate. Administer O2, prepare for ABG. Alert physician.", icon: Siren });
  }

  // Bradycardia + Hypotension
  if (pulse > 0 && pulse < 50 && sys > 0 && sys < 100) {
    alerts.push({ severity: "critical", title: "Symptomatic Bradycardia Risk", message: "Low pulse with low BP — check for AV block, medication effects (beta-blockers). Atropine standby.", icon: ShieldAlert });
  }

  // Tachycardia + Fever
  if (pulse > 100 && temp > 100.4) {
    alerts.push({ severity: "warning", title: "Tachycardia with Fever", message: "Elevated HR may be compensatory to fever. Rule out infection. Consider antipyretics.", icon: AlertTriangle });
  }

  // Isolated hypertension stage 2
  if (sys >= 140 && sys < 180 && dia >= 90 && dia < 120) {
    alerts.push({ severity: "warning", title: "Stage 2 Hypertension", message: "BP 140-179/90-119 — Review anti-hypertensive compliance. Consider medication adjustment.", icon: AlertTriangle });
  }

  // Low SpO2 alone
  if (spo2 > 0 && spo2 < 92 && rr <= 25) {
    alerts.push({ severity: "warning", title: "Hypoxemia", message: "SpO2 < 92%. Apply supplemental oxygen. Monitor for desaturation trend.", icon: AlertTriangle });
  }

  // High pain + elevated vitals
  if (painScore >= 7 && (pulse > 100 || sys > 140)) {
    alerts.push({ severity: "warning", title: "Pain-Related Vital Elevation", message: "Severe pain (≥7/10) with elevated vitals. Administer analgesia before retaking vitals.", icon: Lightbulb });
  }

  // Weight change alert (future: compare with previous)
  // Pulse pressure alert
  if (sys > 0 && dia > 0) {
    const pp = sys - dia;
    if (pp > 60) {
      alerts.push({ severity: "info", title: "Wide Pulse Pressure", message: `Pulse pressure ${pp} mmHg (>60). May indicate aortic regurgitation, thyrotoxicosis, or arterial stiffness.`, icon: Info });
    }
    if (pp < 25 && pp > 0) {
      alerts.push({ severity: "info", title: "Narrow Pulse Pressure", message: `Pulse pressure ${pp} mmHg (<25). May suggest low cardiac output or pericardial effusion.`, icon: Info });
    }
  }

  return alerts;
}

// ── NEWS2 score calculation (National Early Warning Score 2) ──
function calculateNEWS2(sys: number, pulse: number, temp: number, spo2: number, rr: number, isOnO2: boolean = false): { score: number; risk: string; color: string } | null {
  if (!sys || !pulse || !temp || !spo2 || !rr) return null;

  let score = 0;

  // Respiration rate
  if (rr <= 8) score += 3;
  else if (rr <= 11) score += 1;
  else if (rr <= 20) score += 0;
  else if (rr <= 24) score += 2;
  else score += 3;

  // SpO2 Scale 1
  if (spo2 <= 91) score += 3;
  else if (spo2 <= 93) score += 2;
  else if (spo2 <= 95) score += 1;
  else score += 0;

  // On supplemental O2
  if (isOnO2) score += 2;

  // Systolic BP
  if (sys <= 90) score += 3;
  else if (sys <= 100) score += 2;
  else if (sys <= 110) score += 1;
  else if (sys <= 219) score += 0;
  else score += 3;

  // Pulse
  if (pulse <= 40) score += 3;
  else if (pulse <= 50) score += 1;
  else if (pulse <= 90) score += 0;
  else if (pulse <= 110) score += 1;
  else if (pulse <= 130) score += 2;
  else score += 3;

  // Temperature
  if (temp <= 95.0) score += 3;
  else if (temp <= 96.8) score += 1;
  else if (temp <= 100.4) score += 0;
  else if (temp <= 102.2) score += 1;
  else score += 2;

  const risk = score <= 4 ? "Low" : score <= 6 ? "Medium" : "High";
  const color = score <= 4 ? "text-green-600 dark:text-green-400" : score <= 6 ? "text-amber-600 dark:text-amber-400" : "text-red-600 dark:text-red-400";

  return { score, risk, color };
}

// ── Quick Type Parser ──
// Supports: "120/80 72 98.6 98 16" (positional: BP Pulse Temp SpO2 RR)
// Or labeled: "bp 120/80 p 72 t 98.6 spo2 98 rr 16 wt 72 ht 170 pain 3"
interface ParsedQuickType {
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

function parseQuickType(text: string): ParsedQuickType {
  const result: ParsedQuickType = { fieldsFound: [] };
  if (!text.trim()) return result;

  const cleaned = text.trim().toLowerCase();

  // Try labeled parsing first
  const labelPatterns: { keys: RegExp; field: string; handler: (match: string) => void }[] = [
    {
      keys: /(?:^|\s)(?:bp|blood\s*pressure)\s+(\d{2,3})\s*\/\s*(\d{2,3})/i,
      field: "BP",
      handler: (match) => {
        const m = match.match(/(\d{2,3})\s*\/\s*(\d{2,3})/);
        if (m) { result.systolic = m[1]; result.diastolic = m[2]; result.fieldsFound.push("BP"); }
      },
    },
    {
      keys: /(?:^|\s)(?:p|pulse|hr|heart\s*rate)\s+(\d{2,3})(?:\s|$)/i,
      field: "Pulse",
      handler: (_) => {
        const m = cleaned.match(/(?:p|pulse|hr|heart\s*rate)\s+(\d{2,3})(?:\s|$)/);
        if (m) { result.pulse = m[1]; result.fieldsFound.push("Pulse"); }
      },
    },
    {
      keys: /(?:^|\s)(?:t|temp|temperature)\s+(\d{2,3}\.?\d*)(?:\s|$)/i,
      field: "Temp",
      handler: (_) => {
        const m = cleaned.match(/(?:t|temp|temperature)\s+(\d{2,3}\.?\d*)(?:\s|$)/);
        if (m) { result.temp = m[1]; result.fieldsFound.push("Temp"); }
      },
    },
    {
      keys: /(?:^|\s)(?:spo2|sp|o2|sat|oxygen)\s+(\d{2,3})(?:\s|$)/i,
      field: "SpO2",
      handler: (_) => {
        const m = cleaned.match(/(?:spo2|sp|o2|sat|oxygen)\s+(\d{2,3})(?:\s|$)/);
        if (m) { result.spo2 = m[1]; result.fieldsFound.push("SpO2"); }
      },
    },
    {
      keys: /(?:^|\s)(?:rr|resp|respiratory)\s+(\d{1,2})(?:\s|$)/i,
      field: "RR",
      handler: (_) => {
        const m = cleaned.match(/(?:rr|resp|respiratory)\s+(\d{1,2})(?:\s|$)/);
        if (m) { result.respiratoryRate = m[1]; result.fieldsFound.push("RR"); }
      },
    },
    {
      keys: /(?:^|\s)(?:wt|weight|w)\s+(\d{2,3}\.?\d*)(?:\s|$)/i,
      field: "Weight",
      handler: (_) => {
        const m = cleaned.match(/(?:wt|weight|w)\s+(\d{2,3}\.?\d*)(?:\s|$)/);
        if (m) { result.weight = m[1]; result.fieldsFound.push("Weight"); }
      },
    },
    {
      keys: /(?:^|\s)(?:ht|height|h)\s+(\d{2,3})(?:\s|$)/i,
      field: "Height",
      handler: (_) => {
        const m = cleaned.match(/(?:ht|height|h)\s+(\d{2,3})(?:\s|$)/);
        if (m) { result.height = m[1]; result.fieldsFound.push("Height"); }
      },
    },
    {
      keys: /(?:^|\s)(?:pain|ps)\s+(\d{1,2})(?:\s|$)/i,
      field: "Pain",
      handler: (_) => {
        const m = cleaned.match(/(?:pain|ps)\s+(\d{1,2})(?:\s|$)/);
        if (m) { const v = Math.min(10, Number(m[1])); result.painScore = v; result.fieldsFound.push("Pain"); }
      },
    },
  ];

  // Check if labeled format (has any label keyword)
  const hasLabels = /(?:^|\s)(?:bp|p|pulse|hr|t|temp|spo2|sp|o2|sat|rr|resp|wt|weight|ht|height|pain|ps|blood\s*pressure|heart\s*rate|temperature|oxygen|respiratory)\s+\d/i.test(text);

  if (hasLabels) {
    for (const lp of labelPatterns) {
      if (lp.keys.test(text)) {
        lp.handler(text);
      }
    }
    // Also check for standalone BP pattern without label
    if (!result.systolic) {
      const bpMatch = text.match(/(\d{2,3})\s*\/\s*(\d{2,3})/);
      if (bpMatch) { result.systolic = bpMatch[1]; result.diastolic = bpMatch[2]; result.fieldsFound.push("BP"); }
    }
  } else {
    // Positional parsing: tokens separated by space
    // BP (has /), then numbers in order: Pulse, Temp, SpO2, RR, Weight, Height
    const tokens = text.trim().split(/\s+/);
    const numberTokens: string[] = [];

    for (const tok of tokens) {
      if (/^\d{2,3}\s*\/\s*\d{2,3}$/.test(tok)) {
        const [s, d] = tok.split("/");
        result.systolic = s.trim();
        result.diastolic = d.trim();
        result.fieldsFound.push("BP");
      } else if (/^\d+\.?\d*$/.test(tok)) {
        numberTokens.push(tok);
      }
    }

    // Assign numbers positionally: Pulse, Temp, SpO2, RR, Weight, Height
    const positionalFields: { field: string; key: keyof ParsedQuickType; check: (v: number) => boolean }[] = [
      { field: "Pulse", key: "pulse", check: (v) => v >= 20 && v <= 250 },
      { field: "Temp", key: "temp", check: (v) => (v >= 85 && v <= 110) || (v >= 35 && v <= 43) },
      { field: "SpO2", key: "spo2", check: (v) => v >= 50 && v <= 100 },
      { field: "RR", key: "respiratoryRate", check: (v) => v >= 4 && v <= 60 },
      { field: "Weight", key: "weight", check: (v) => v >= 1 && v <= 300 },
      { field: "Height", key: "height", check: (v) => v >= 30 && v <= 250 },
    ];

    // Smart assignment - try to match numbers to most likely fields
    const usedIndices = new Set<number>();

    for (const pf of positionalFields) {
      for (let i = 0; i < numberTokens.length; i++) {
        if (usedIndices.has(i)) continue;
        const v = Number(numberTokens[i]);
        if (pf.check(v)) {
          (result as any)[pf.key] = numberTokens[i];
          result.fieldsFound.push(pf.field);
          usedIndices.add(i);
          break;
        }
      }
    }

    // If no smart match, fall back to simple positional
    if (result.fieldsFound.length <= 1 && numberTokens.length > 0) {
      const assignOrder: (keyof ParsedQuickType)[] = ["pulse", "temp", "spo2", "respiratoryRate"];
      numberTokens.forEach((tok, i) => {
        if (i < assignOrder.length) {
          (result as any)[assignOrder[i]] = tok;
          result.fieldsFound.push(["Pulse", "Temp", "SpO2", "RR"][i]);
        }
      });
    }
  }

  return result;
}

// Quick type presets
const quickTypePresets = [
  { label: "Normal", text: "120/80 72 98.6 98 16", desc: "All normal vitals" },
  { label: "Hypertensive", text: "bp 150/95 p 82 t 98.4 spo2 97 rr 18", desc: "High BP" },
  { label: "Febrile", text: "bp 110/70 p 105 t 102 spo2 96 rr 22", desc: "Fever" },
  { label: "Low SpO2", text: "bp 115/75 p 88 t 98.2 spo2 89 rr 26", desc: "Hypoxia" },
  { label: "Shock", text: "bp 85/55 p 120 t 97 spo2 91 rr 28", desc: "Hypotension" },
];

// ── Vitals data interface ──
export interface VitalsData {
  bp: string;
  pulse: number;
  temp: number;
  spo2: number;
  weight: number;
  height: number;
  respiratoryRate: number;
  painScore: number;
  notes: string;
  recordedBy: string;
  recordedAt: string;
}

export interface ExistingVitalsData {
  bp?: string;
  pulse?: number;
  temp?: number;
  spo2?: number;
  weight?: number;
  height?: number;
  respiratoryRate?: number;
  painScore?: number;
  notes?: string;
  recordedBy?: string;
  recordedAt?: string;
}

interface VitalsEntryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (vitals: VitalsData) => void;
  patientName: string;
  patientId: string;
  tokenNo: string;
  existingVitals?: ExistingVitalsData | null;
  previousVitals?: PreviousVitalsRecord | null;
  readOnly?: boolean;
}

export function VitalsEntryModal({
  isOpen,
  onClose,
  onSave,
  patientName,
  patientId,
  tokenNo,
  existingVitals,
  previousVitals = null,
  readOnly = false,
}: VitalsEntryModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);

  const [systolic, setSystolic] = useState("");
  const [diastolic, setDiastolic] = useState("");
  const [pulse, setPulse] = useState("");
  const [temp, setTemp] = useState("");
  const [spo2, setSpo2] = useState("");
  const [weight, setWeight] = useState("");
  const [height, setHeight] = useState("");
  const [respiratoryRate, setRespiratoryRate] = useState("");
  const [painScore, setPainScore] = useState(0);
  const [notes, setNotes] = useState("");

  // Smart mode state
  const [smartMode, setSmartMode] = useState(true);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showAlerts, setShowAlerts] = useState(true);
  const [isOnSupplementalO2, setIsOnSupplementalO2] = useState(false);

  // Quick Type state
  const quickTypeRef = useRef<HTMLInputElement>(null);
  const [quickTypeInput, setQuickTypeInput] = useState("");
  const [quickTypeParsed, setQuickTypeParsed] = useState<ParsedQuickType>({ fieldsFound: [] });
  const [showQuickTypeHelp, setShowQuickTypeHelp] = useState(false);

  const prevVitals = previousVitals;

  // Initialize from existing vitals
  useEffect(() => {
    if (existingVitals) {
      if (existingVitals.bp) {
        const parts = existingVitals.bp.split("/");
        setSystolic(parts[0] || "");
        setDiastolic(parts[1] || "");
      }
      if (existingVitals.pulse) setPulse(String(existingVitals.pulse));
      if (existingVitals.temp) setTemp(String(existingVitals.temp));
      if (existingVitals.spo2) setSpo2(String(existingVitals.spo2));
      if (existingVitals.weight) setWeight(String(existingVitals.weight));
      if (existingVitals.height) setHeight(String(existingVitals.height));
      if (existingVitals.respiratoryRate) setRespiratoryRate(String(existingVitals.respiratoryRate));
      if (existingVitals.painScore) setPainScore(existingVitals.painScore);
      if (existingVitals.notes) setNotes(existingVitals.notes);
    } else {
      setSystolic(""); setDiastolic(""); setPulse(""); setTemp(""); setSpo2("");
      setWeight(""); setHeight(""); setRespiratoryRate(""); setPainScore(0); setNotes("");
    }
  }, [existingVitals, isOpen]);

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  // Close on click outside
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (modalRef.current && !modalRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const timer = setTimeout(() => {
      document.addEventListener("mousedown", handleClickOutside);
    }, 10);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen, onClose]);

  const sysN = Number(systolic);
  const diaN = Number(diastolic);
  const pulseN = Number(pulse);
  const tempN = Number(temp);
  const spo2N = Number(spo2);
  const rrN = Number(respiratoryRate);
  const wtN = Number(weight);
  const htN = Number(height);

  // Smart features computed values — must stay before early return to keep hook count stable
  const validationIssues = useMemo(() => validateVitals(sysN, diaN, pulseN, tempN, spo2N, rrN, wtN, htN), [sysN, diaN, pulseN, tempN, spo2N, rrN, wtN, htN]);
  const clinicalAlerts = useMemo(() => getClinicalAlerts(sysN, diaN, pulseN, tempN, spo2N, rrN, painScore), [sysN, diaN, pulseN, tempN, spo2N, rrN, painScore]);
  const news2 = useMemo(() => calculateNEWS2(sysN, pulseN, tempN, spo2N, rrN, isOnSupplementalO2), [sysN, pulseN, tempN, spo2N, rrN, isOnSupplementalO2]);

  if (!isOpen) return null;

  const bmi = wtN > 0 && htN > 0 ? (wtN / ((htN / 100) ** 2)).toFixed(1) : null;
  const bmiCategory = bmi
    ? Number(bmi) < 18.5 ? "Underweight" : Number(bmi) < 25 ? "Normal" : Number(bmi) < 30 ? "Overweight" : "Obese"
    : null;
  const bmiColor = bmiCategory === "Normal" ? "text-green-600 dark:text-green-400"
    : bmiCategory === "Underweight" ? "text-amber-600 dark:text-amber-400"
    : bmiCategory === "Overweight" ? "text-amber-600 dark:text-amber-400"
    : bmiCategory === "Obese" ? "text-red-600 dark:text-red-400" : "";

  // Count alerts
  const vitalChecks = [
    { key: "systolic", val: sysN }, { key: "diastolic", val: diaN },
    { key: "pulse", val: pulseN }, { key: "temp", val: tempN },
    { key: "spo2", val: spo2N }, { key: "respiratoryRate", val: rrN },
  ];
  const warningCount = vitalChecks.filter((v) => getVitalStatus(v.key, v.val) === "warning").length;
  const criticalCount = vitalChecks.filter((v) => getVitalStatus(v.key, v.val) === "critical").length;

  // Trend comparison with previous vitals
  const getTrend = (current: number, previous: number, threshold: number = 5): "up" | "down" | "stable" | "none" => {
    if (!current || !previous) return "none";
    const diff = current - previous;
    if (Math.abs(diff) <= threshold) return "stable";
    return diff > 0 ? "up" : "down";
  };

  const applyTemplate = (t: VitalsTemplate) => {
    setSystolic(t.values.systolic);
    setDiastolic(t.values.diastolic);
    setPulse(t.values.pulse);
    setTemp(t.values.temp);
    setSpo2(t.values.spo2);
    setRespiratoryRate(t.values.respiratoryRate);
    setPainScore(t.values.painScore);
    if (t.values.weight) setWeight(t.values.weight);
    if (t.values.height) setHeight(t.values.height);
    setShowTemplates(false);
  };

  const autoFillFromPrevious = () => {
    if (!prevVitals) return;
    const [pSys, pDia] = prevVitals.bp.split("/");
    setSystolic(pSys); setDiastolic(pDia);
    setPulse(String(prevVitals.pulse));
    setTemp(String(prevVitals.temp));
    setSpo2(String(prevVitals.spo2));
    setRespiratoryRate(String(prevVitals.respiratoryRate));
    setWeight(String(prevVitals.weight));
    setHeight(String(prevVitals.height));
    setPainScore(prevVitals.painScore);
  };

  const resetAll = () => {
    setSystolic(""); setDiastolic(""); setPulse(""); setTemp(""); setSpo2("");
    setWeight(""); setHeight(""); setRespiratoryRate(""); setPainScore(0); setNotes("");
    setQuickTypeInput(""); setQuickTypeParsed({ fieldsFound: [] });
  };

  // Quick Type handlers
  const handleQuickTypeChange = (value: string) => {
    setQuickTypeInput(value);
    const parsed = parseQuickType(value);
    setQuickTypeParsed(parsed);
  };

  const applyQuickType = () => {
    const p = quickTypeParsed;
    if (p.fieldsFound.length === 0) return;
    if (p.systolic) setSystolic(p.systolic);
    if (p.diastolic) setDiastolic(p.diastolic);
    if (p.pulse) setPulse(p.pulse);
    if (p.temp) setTemp(p.temp);
    if (p.spo2) setSpo2(p.spo2);
    if (p.respiratoryRate) setRespiratoryRate(p.respiratoryRate);
    if (p.weight) setWeight(p.weight);
    if (p.height) setHeight(p.height);
    if (p.painScore !== undefined) setPainScore(p.painScore);
    setQuickTypeInput("");
    setQuickTypeParsed({ fieldsFound: [] });
  };

  const handleQuickTypeKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      applyQuickType();
    }
    if (e.key === "Escape") {
      setQuickTypeInput("");
      setQuickTypeParsed({ fieldsFound: [] });
    }
  };

  const applyQuickTypePreset = (text: string) => {
    setQuickTypeInput(text);
    const parsed = parseQuickType(text);
    setQuickTypeParsed(parsed);
    quickTypeRef.current?.focus();
  };

  const handleSave = () => {
    const now = new Date();
    const vitals: VitalsData = {
      bp: systolic && diastolic ? `${systolic}/${diastolic}` : "",
      pulse: pulseN || 0,
      temp: tempN || 0,
      spo2: spo2N || 0,
      weight: wtN || 0,
      height: htN || 0,
      respiratoryRate: rrN || 0,
      painScore,
      notes,
      recordedBy: "Nurse Anita Sharma",
      recordedAt: now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true }).toUpperCase(),
    };
    onSave(vitals);
  };

  const painColors = [
    "bg-green-500", "bg-green-400", "bg-lime-400", "bg-yellow-400",
    "bg-amber-400", "bg-amber-500", "bg-orange-500", "bg-red-400",
    "bg-red-500", "bg-red-600", "bg-red-700",
  ];

  const hasAnyAlerts = smartMode && !readOnly && (clinicalAlerts.length > 0 || validationIssues.length > 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        ref={modalRef}
        className="w-full max-w-4xl bg-white dark:bg-zinc-900 border border-gray-300 dark:border-zinc-700 rounded-lg shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
      >
        {/* Header */}
        <div className={`m-5 mb-0 flex flex-wrap items-center justify-between gap-3 flex-shrink-0 ${MODAL_HEADER_BAND_CLASS}`}>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-white/20 text-white ring-1 ring-white/30">
              {smartMode ? (
                <Sparkles className="w-4.5 h-4.5" />
              ) : (
                <Activity className="w-4.5 h-4.5" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg leading-tight font-semibold tracking-tight">
                  {readOnly ? "Vitals — Read Only" : smartMode ? "Smart Vitals" : "Record Vitals"}
                </h3>
                {!readOnly && (
                  <button
                    onClick={() => setSmartMode(!smartMode)}
                    className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.5625rem] border transition-all ${
                      smartMode
                        ? "bg-white text-violet-600 border-transparent"
                        : "bg-white/15 text-white border-white/40"
                    }`}
                    style={{ fontWeight: 600 }}
                  >
                    <Zap className="w-2.5 h-2.5" />
                    {smartMode ? "Smart ON" : "Smart OFF"}
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="text-xs text-white/85">{patientName}</span>
                <Badge variant="outline" className="text-[0.5625rem] px-1.5 py-0 border-white/40 bg-white/15 text-white">{tokenNo}</Badge>
                {displayRef(patientId) ? (
                  <Badge variant="outline" className="text-[0.5625rem] px-1.5 py-0 border-white/40 bg-white/15 text-white">{displayRef(patientId)}</Badge>
                ) : null}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {/* NEWS2 score badge */}
            {smartMode && news2 && !readOnly && (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-transparent">
                <span className="text-[0.5625rem] text-gray-500 dark:text-zinc-400 uppercase" style={{ fontWeight: 600 }}>NEWS2</span>
                <span className={`text-sm ${news2.color}`} style={{ fontWeight: 700 }}>{news2.score}</span>
                <Badge variant="outline" className={`text-[0.5rem] px-1 py-0 ${news2.color} border-current/30`}>
                  {news2.risk}
                </Badge>
              </div>
            )}
            {/* Alert summary */}
            {(criticalCount > 0 || warningCount > 0) && !readOnly && (
              <div className="flex items-center gap-1.5">
                {criticalCount > 0 && (
                  <Badge variant="outline" className="text-[0.5625rem] px-1.5 py-0 border-transparent bg-white text-red-600">
                    <AlertTriangle className="w-2.5 h-2.5 mr-0.5" />{criticalCount} Critical
                  </Badge>
                )}
                {warningCount > 0 && (
                  <Badge variant="outline" className="text-[0.5625rem] px-1.5 py-0 border-transparent bg-white text-amber-600">
                    <AlertTriangle className="w-2.5 h-2.5 mr-0.5" />{warningCount} Warning
                  </Badge>
                )}
              </div>
            )}
            <button
              type="button" aria-label="Close" onClick={onClose}
              className={MODAL_HEADER_CLOSE_CLASS}
            >
              <X />
            </button>
          </div>
        </div>

        {/* Smart toolbar */}
        {smartMode && !readOnly && (
          <div className="px-5 py-2 border-b border-gray-100 dark:border-zinc-800/60 bg-gray-50/50 dark:bg-zinc-900/40 flex items-center gap-2 flex-shrink-0 flex-wrap">
            <Button
              variant="outline" size="sm"
              onClick={() => setShowTemplates(!showTemplates)}
              className="h-7 text-[0.6875rem] px-2.5 gap-1.5 border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
            >
              <ClipboardList className="w-3 h-3" />
              Quick Templates
              {showTemplates ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </Button>
            <Button
              variant="outline" size="sm"
              onClick={autoFillFromPrevious}
              className="h-7 text-[0.6875rem] px-2.5 gap-1.5 border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
            >
              <History className="w-3 h-3" />
              Fill from Last Visit
            </Button>
            <Button
              variant="outline" size="sm"
              onClick={resetAll}
              className="h-7 text-[0.6875rem] px-2.5 gap-1.5 border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
            >
              <RotateCcw className="w-3 h-3" />
              Reset All
            </Button>
            <div className="flex-1" />
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={isOnSupplementalO2}
                onChange={(e) => setIsOnSupplementalO2(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-gray-300 dark:border-zinc-600"
              />
              <span className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">On Supplemental O₂</span>
            </label>
          </div>
        )}

        {/* Quick Templates Panel */}
        {smartMode && showTemplates && !readOnly && (
          <div className="px-5 py-3 border-b border-gray-100 dark:border-zinc-800/60 bg-violet-50/30 dark:bg-violet-950/10 flex-shrink-0">
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
              {quickTemplates.map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    onClick={() => applyTemplate(t)}
                    className="flex items-start gap-2.5 p-2.5 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black hover:border-violet-300 dark:hover:border-violet-700 hover:bg-violet-50/50 dark:hover:bg-violet-950/20 transition-colors text-left"
                  >
                    <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${t.color}`} />
                    <div>
                      <div className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{t.label}</div>
                      <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 mt-0.5 leading-tight">{t.description}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ── Quick Type Input Bar ── */}
        {smartMode && !readOnly && (
          <div className="px-5 py-2.5 border-b border-gray-100 dark:border-zinc-800/60 bg-white dark:bg-zinc-900 flex-shrink-0">
            <div className="relative">
              <div className="flex items-center gap-2 border border-violet-200 dark:border-violet-800/50 rounded-lg bg-violet-50/30 dark:bg-violet-950/10 focus-within:border-violet-400 dark:focus-within:border-violet-600 focus-within:ring-2 focus-within:ring-violet-500/20 transition-all">
                <div className="flex items-center gap-1.5 pl-3 shrink-0">
                  <Keyboard className="w-4 h-4 text-violet-500" />
                  <span className="text-[0.625rem] text-violet-500 uppercase tracking-wider hidden md:inline" style={{ fontWeight: 700 }}>Quick Type</span>
                </div>
                <input
                  ref={quickTypeRef}
                  value={quickTypeInput}
                  onChange={(e) => handleQuickTypeChange(e.target.value)}
                  onKeyDown={handleQuickTypeKeyDown}
                  onFocus={() => setShowQuickTypeHelp(true)}
                  onBlur={() => setTimeout(() => setShowQuickTypeHelp(false), 200)}
                  placeholder="120/80 72 98.6 98 16 &nbsp;or&nbsp; bp 130/85 p 78 t 99.2 spo2 96 rr 18"
                  className="flex-1 bg-transparent text-sm text-gray-900 dark:text-white placeholder:text-gray-300 dark:placeholder:text-zinc-600 outline-none py-2.5"
                />
                {quickTypeInput && quickTypeParsed.fieldsFound.length > 0 && (
                  <button
                    onClick={applyQuickType}
                    className="shrink-0 flex items-center gap-1 px-3 py-1.5 mr-1.5 rounded-md text-[0.6875rem] text-white transition-colors"
                    style={{ backgroundColor: "var(--brand-primary)", fontWeight: 500 }}
                  >
                    <CornerDownLeft className="w-3 h-3" />
                    Apply
                  </button>
                )}
                {quickTypeInput && quickTypeParsed.fieldsFound.length === 0 && (
                  <span className="shrink-0 text-[0.625rem] text-red-400 mr-3">No fields detected</span>
                )}
                {(
                  <span className="shrink-0 text-[0.625rem] text-gray-300 dark:text-zinc-600 mr-3 hidden md:inline">Enter ↵ to apply</span>
                )}
              </div>

              {/* Live parse preview */}
              {quickTypeInput && quickTypeParsed.fieldsFound.length > 0 && (
                <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 shrink-0">Parsed:</span>
                  {quickTypeParsed.systolic && quickTypeParsed.diastolic && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[0.625rem] bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 border border-green-200 dark:border-green-800">
                      <Activity className="w-2.5 h-2.5" /> BP {quickTypeParsed.systolic}/{quickTypeParsed.diastolic}
                    </span>
                  )}
                  {quickTypeParsed.pulse && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[0.625rem] bg-pink-50 dark:bg-pink-900/20 text-pink-700 dark:text-pink-400 border border-pink-200 dark:border-pink-800">
                      <Heart className="w-2.5 h-2.5" /> P {quickTypeParsed.pulse}
                    </span>
                  )}
                  {quickTypeParsed.temp && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[0.625rem] bg-orange-50 dark:bg-orange-900/20 text-orange-700 dark:text-orange-400 border border-orange-200 dark:border-orange-800">
                      <Thermometer className="w-2.5 h-2.5" /> T {quickTypeParsed.temp}°F
                    </span>
                  )}
                  {quickTypeParsed.spo2 && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[0.625rem] bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800">
                      <Droplets className="w-2.5 h-2.5" /> SpO2 {quickTypeParsed.spo2}%
                    </span>
                  )}
                  {quickTypeParsed.respiratoryRate && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[0.625rem] bg-cyan-50 dark:bg-cyan-900/20 text-cyan-700 dark:text-cyan-400 border border-cyan-200 dark:border-cyan-800">
                      <Wind className="w-2.5 h-2.5" /> RR {quickTypeParsed.respiratoryRate}
                    </span>
                  )}
                  {quickTypeParsed.weight && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[0.625rem] bg-gray-100 dark:bg-zinc-800 text-gray-700 dark:text-zinc-300 border border-gray-200 dark:border-zinc-700">
                      <Weight className="w-2.5 h-2.5" /> Wt {quickTypeParsed.weight}kg
                    </span>
                  )}
                  {quickTypeParsed.height && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[0.625rem] bg-gray-100 dark:bg-zinc-800 text-gray-700 dark:text-zinc-300 border border-gray-200 dark:border-zinc-700">
                      <Ruler className="w-2.5 h-2.5" /> Ht {quickTypeParsed.height}cm
                    </span>
                  )}
                  {quickTypeParsed.painScore !== undefined && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[0.625rem] bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-400 border border-purple-200 dark:border-purple-800">
                      <Brain className="w-2.5 h-2.5" /> Pain {quickTypeParsed.painScore}/10
                    </span>
                  )}
                </div>
              )}

              {/* Quick presets chips */}
              {showQuickTypeHelp && (
                <div className="mt-2 space-y-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 shrink-0">Presets:</span>
                    {quickTypePresets.map((preset) => (
                      <button
                        key={preset.label}
                        onMouseDown={(e) => { e.preventDefault(); applyQuickTypePreset(preset.text); }}
                        className="px-2 py-1 rounded-md text-[0.625rem] bg-gray-50 dark:bg-zinc-800 text-gray-600 dark:text-zinc-300 hover:bg-violet-50 dark:hover:bg-violet-950/30 hover:text-violet-600 dark:hover:text-violet-400 border border-gray-200 dark:border-zinc-700 hover:border-violet-300 dark:hover:border-violet-700 transition-colors"
                        style={{ fontWeight: 500 }}
                      >
                        {preset.label}
                        <span className="ml-1 text-gray-300 dark:text-zinc-600" style={{ fontWeight: 400 }}>({preset.desc})</span>
                      </button>
                    ))}
                  </div>
                  <div className="text-[0.625rem] text-gray-400 dark:text-zinc-600 leading-relaxed px-0.5">
                    <span style={{ fontWeight: 600 }}>Syntax:</span>{" "}
                    <code className="px-1 py-0.5 bg-gray-100 dark:bg-zinc-800 rounded text-violet-600 dark:text-violet-400">120/80 72 98.6 98 16</code> (positional: BP Pulse Temp SpO2 RR) or{" "}
                    <code className="px-1 py-0.5 bg-gray-100 dark:bg-zinc-800 rounded text-violet-600 dark:text-violet-400">bp 130/85 p 78 t 99.2 spo2 96 rr 18 wt 72 ht 170 pain 3</code> (labeled)
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Body — scrollable */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">

          {/* ── Validation issues (impossible values) ── */}
          {smartMode && validationIssues.length > 0 && !readOnly && (
            <div className="space-y-1.5">
              {validationIssues.map((issue, idx) => (
                <div
                  key={idx}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs ${
                    issue.type === "impossible"
                      ? "bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400"
                      : "bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-400"
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span style={{ fontWeight: 500 }}>{issue.type === "impossible" ? "Invalid:" : "Verify:"}</span>
                  <span>{issue.message}</span>
                </div>
              ))}
            </div>
          )}

          {/* ── Smart: Previous Visit Comparison Bar ── */}
          {smartMode && prevVitals && !readOnly && (
            <div className="px-3 py-2.5 rounded-lg bg-indigo-50/50 dark:bg-indigo-950/15 border border-indigo-100 dark:border-indigo-900/30">
              <div className="flex items-center gap-1.5 mb-2">
                <History className="w-3.5 h-3.5 text-indigo-500" />
                <span className="text-[0.6875rem] text-indigo-700 dark:text-indigo-300" style={{ fontWeight: 600 }}>
                  Last Visit — {prevVitals.date}
                </span>
                <span className="text-[0.625rem] text-indigo-400 dark:text-indigo-500">by {prevVitals.recordedBy}</span>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {[
                  { label: "BP", prev: prevVitals.bp, curr: `${systolic || "—"}/${diastolic || "—"}` },
                  { label: "Pulse", prev: String(prevVitals.pulse), curr: pulse || "—", trend: getTrend(pulseN, prevVitals.pulse, 5) },
                  { label: "Temp", prev: String(prevVitals.temp), curr: temp || "—", trend: getTrend(tempN, prevVitals.temp, 0.5) },
                  { label: "SpO2", prev: `${prevVitals.spo2}%`, curr: spo2 ? `${spo2}%` : "—", trend: getTrend(spo2N, prevVitals.spo2, 1) },
                  { label: "RR", prev: String(prevVitals.respiratoryRate), curr: respiratoryRate || "—", trend: getTrend(rrN, prevVitals.respiratoryRate, 2) },
                  { label: "Wt", prev: `${prevVitals.weight}kg`, curr: weight ? `${weight}kg` : "—", trend: getTrend(wtN, prevVitals.weight, 1) },
                ].map((v) => (
                  <div key={v.label} className="flex items-center gap-1 text-[0.625rem]">
                    <span className="text-indigo-600 dark:text-indigo-400" style={{ fontWeight: 600 }}>{v.label}:</span>
                    <span className="text-indigo-400 dark:text-indigo-500">{v.prev}</span>
                    <ArrowRight className="w-2.5 h-2.5 text-indigo-300 dark:text-indigo-600" />
                    <span className="text-indigo-700 dark:text-indigo-300" style={{ fontWeight: 600 }}>{v.curr}</span>
                    {v.trend && v.trend !== "none" && (
                      v.trend === "up" ? <TrendingUp className="w-3 h-3 text-red-400" />
                      : v.trend === "down" ? <TrendingDown className="w-3 h-3 text-blue-400" />
                      : <Minus className="w-3 h-3 text-green-400" />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── Primary Vitals ── */}
          <div>
            <h4 className="text-[0.6875rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider mb-3" style={{ fontWeight: 600 }}>
              Primary Vitals
            </h4>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
              {/* Blood Pressure */}
              <VitalInputCard
                label="Blood Pressure"
                icon={Activity}
                status={
                  sysN > 0
                    ? getVitalStatus("systolic", sysN) === "critical" || getVitalStatus("diastolic", diaN) === "critical"
                      ? "critical"
                      : getVitalStatus("systolic", sysN) === "warning" || getVitalStatus("diastolic", diaN) === "warning"
                        ? "warning" : "normal"
                    : "none"
                }
                readOnly={readOnly}
                trend={smartMode ? getTrendBP(sysN, diaN, prevVitals) : undefined}
                prevValue={smartMode ? prevVitals?.bp : undefined}
              >
                <div className="flex items-center gap-2">
                  <Input type="number" placeholder="120" value={systolic} onChange={(e) => setSystolic(e.target.value)}
                    className="h-9 text-center flex-1" disabled={readOnly} />
                  <span className="text-gray-400 dark:text-zinc-500 text-lg">/</span>
                  <Input type="number" placeholder="80" value={diastolic} onChange={(e) => setDiastolic(e.target.value)}
                    className="h-9 text-center flex-1" disabled={readOnly} />
                  <span className="text-xs text-gray-400 dark:text-zinc-500 shrink-0">mmHg</span>
                </div>
              </VitalInputCard>

              {/* Pulse */}
              <VitalInputCard
                label="Pulse Rate" icon={Heart}
                status={getVitalStatus("pulse", pulseN)}
                readOnly={readOnly}
                trend={smartMode ? getTrend(pulseN, prevVitals?.pulse || 0, 5) : undefined}
                prevValue={smartMode && prevVitals ? String(prevVitals.pulse) : undefined}
              >
                <div className="flex items-center gap-2">
                  <Input type="number" placeholder="72" value={pulse} onChange={(e) => setPulse(e.target.value)}
                    className="h-9 flex-1" disabled={readOnly} />
                  <span className="text-xs text-gray-400 dark:text-zinc-500 shrink-0">bpm</span>
                </div>
              </VitalInputCard>

              {/* Temperature */}
              <VitalInputCard
                label="Temperature" icon={Thermometer}
                status={getVitalStatus("temp", tempN)}
                readOnly={readOnly}
                trend={smartMode ? getTrend(tempN, prevVitals?.temp || 0, 0.5) : undefined}
                prevValue={smartMode && prevVitals ? String(prevVitals.temp) : undefined}
              >
                <div className="flex items-center gap-2">
                  <Input type="number" step="0.1" placeholder="98.6" value={temp} onChange={(e) => setTemp(e.target.value)}
                    className="h-9 flex-1" disabled={readOnly} />
                  <span className="text-xs text-gray-400 dark:text-zinc-500 shrink-0">°F</span>
                </div>
              </VitalInputCard>

              {/* SpO2 */}
              <VitalInputCard
                label="SpO2" icon={Droplets}
                status={getVitalStatus("spo2", spo2N)}
                readOnly={readOnly}
                trend={smartMode ? getTrend(spo2N, prevVitals?.spo2 || 0, 1) : undefined}
                prevValue={smartMode && prevVitals ? `${prevVitals.spo2}%` : undefined}
              >
                <div className="flex items-center gap-2">
                  <Input type="number" placeholder="98" value={spo2} onChange={(e) => setSpo2(e.target.value)}
                    className="h-9 flex-1" disabled={readOnly} />
                  <span className="text-xs text-gray-400 dark:text-zinc-500 shrink-0">%</span>
                </div>
              </VitalInputCard>

              {/* Respiratory Rate */}
              <VitalInputCard
                label="Respiratory Rate" icon={Wind}
                status={getVitalStatus("respiratoryRate", rrN)}
                readOnly={readOnly}
                trend={smartMode ? getTrend(rrN, prevVitals?.respiratoryRate || 0, 2) : undefined}
                prevValue={smartMode && prevVitals ? String(prevVitals.respiratoryRate) : undefined}
              >
                <div className="flex items-center gap-2">
                  <Input type="number" placeholder="16" value={respiratoryRate} onChange={(e) => setRespiratoryRate(e.target.value)}
                    className="h-9 flex-1" disabled={readOnly} />
                  <span className="text-xs text-gray-400 dark:text-zinc-500 shrink-0">/min</span>
                </div>
              </VitalInputCard>

              {/* Pain Score */}
              <VitalInputCard
                label="Pain Score" icon={Brain}
                status={painScore >= 7 ? "critical" : painScore >= 4 ? "warning" : painScore > 0 ? "normal" : "none"}
                readOnly={readOnly}
                prevValue={smartMode && prevVitals ? `${prevVitals.painScore}/10` : undefined}
              >
                <div className="flex items-center gap-1.5">
                  {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((score) => (
                    <button
                      key={score}
                      onClick={() => !readOnly && setPainScore(score)}
                      className={`w-6 h-6 rounded text-[0.625rem] flex items-center justify-center transition-all ${
                        score <= painScore && painScore > 0
                          ? `${painColors[score]} text-white`
                          : "bg-gray-100 dark:bg-zinc-800 text-gray-400 dark:text-zinc-500"
                      } ${readOnly ? "cursor-default" : "cursor-pointer hover:scale-110"}`}
                      disabled={readOnly}
                      style={{ fontWeight: 700 }}
                    >
                      {score}
                    </button>
                  ))}
                </div>
              </VitalInputCard>
            </div>
          </div>

          {/* ── Anthropometrics ── */}
          <div>
            <h4 className="text-[0.6875rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider mb-3" style={{ fontWeight: 600 }}>
              Anthropometrics
            </h4>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
              <div className="p-4 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-1.5">
                    <Weight className="w-4 h-4 text-gray-400 dark:text-zinc-500" />
                    <Label className="text-xs text-gray-500 dark:text-zinc-400">Weight</Label>
                  </div>
                  {smartMode && prevVitals && (
                    <span className="text-[0.5625rem] text-gray-400 dark:text-zinc-600">prev: {prevVitals.weight}kg</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Input type="number" placeholder="70" value={weight} onChange={(e) => setWeight(e.target.value)}
                    className="h-9 flex-1" disabled={readOnly} />
                  <span className="text-xs text-gray-400 dark:text-zinc-500 shrink-0">kg</span>
                </div>
              </div>

              <div className="p-4 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-1.5">
                    <Ruler className="w-4 h-4 text-gray-400 dark:text-zinc-500" />
                    <Label className="text-xs text-gray-500 dark:text-zinc-400">Height</Label>
                  </div>
                  {smartMode && prevVitals && (
                    <span className="text-[0.5625rem] text-gray-400 dark:text-zinc-600">prev: {prevVitals.height}cm</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Input type="number" placeholder="170" value={height} onChange={(e) => setHeight(e.target.value)}
                    className="h-9 flex-1" disabled={readOnly} />
                  <span className="text-xs text-gray-400 dark:text-zinc-500 shrink-0">cm</span>
                </div>
              </div>

              <div className="p-4 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50/50 dark:bg-zinc-900/30">
                <div className="flex items-center gap-1.5 mb-3">
                  <Info className="w-4 h-4 text-gray-400 dark:text-zinc-500" />
                  <Label className="text-xs text-gray-500 dark:text-zinc-400">BMI (Auto)</Label>
                </div>
                {bmi ? (
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{bmi}</span>
                    <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">kg/m²</span>
                    <Badge variant="outline" className={`text-[0.5625rem] px-1.5 py-0 ${bmiColor} border-current/20`}>
                      {bmiCategory}
                    </Badge>
                  </div>
                ) : (
                  <span className="text-xs text-gray-300 dark:text-zinc-600">Enter weight & height</span>
                )}
              </div>
            </div>
          </div>

          {/* ── Smart Clinical Alerts Panel ── */}
          {hasAnyAlerts && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5 text-violet-500" />
                  <h4 className="text-[0.6875rem] text-violet-600 dark:text-violet-400 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                    Smart Clinical Alerts
                  </h4>
                  <Badge variant="outline" className="text-[0.5rem] px-1 py-0 text-violet-500 border-violet-200 dark:border-violet-800">
                    {clinicalAlerts.length}
                  </Badge>
                </div>
                <button
                  onClick={() => setShowAlerts(!showAlerts)}
                  className="text-[0.625rem] text-gray-400 dark:text-zinc-500 hover:text-gray-600 dark:hover:text-zinc-300 flex items-center gap-0.5"
                >
                  {showAlerts ? "Hide" : "Show"}
                  {showAlerts ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
              </div>
              {showAlerts && (
                <div className="space-y-2">
                  {clinicalAlerts.map((alert, idx) => {
                    const AlertIcon = alert.icon;
                    return (
                      <div
                        key={idx}
                        className={`flex items-start gap-2.5 px-3 py-2.5 rounded-lg border ${
                          alert.severity === "critical"
                            ? "bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-800"
                            : alert.severity === "warning"
                              ? "bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800"
                              : "bg-blue-50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-800"
                        }`}
                      >
                        <AlertIcon className={`w-4 h-4 mt-0.5 shrink-0 ${
                          alert.severity === "critical" ? "text-red-500" : alert.severity === "warning" ? "text-amber-500" : "text-blue-500"
                        }`} />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className={`text-xs ${
                              alert.severity === "critical" ? "text-red-700 dark:text-red-400"
                              : alert.severity === "warning" ? "text-amber-700 dark:text-amber-400"
                              : "text-blue-700 dark:text-blue-400"
                            }`} style={{ fontWeight: 600 }}>
                              {alert.title}
                            </span>
                            <Badge variant="outline" className={`text-[0.5rem] px-1 py-0 ${
                              alert.severity === "critical" ? "text-red-500 border-red-300 dark:border-red-700"
                              : alert.severity === "warning" ? "text-amber-500 border-amber-300 dark:border-amber-700"
                              : "text-blue-500 border-blue-300 dark:border-blue-700"
                            }`}>
                              {alert.severity}
                            </Badge>
                          </div>
                          <p className={`text-[0.6875rem] mt-0.5 leading-relaxed ${
                            alert.severity === "critical" ? "text-red-600/80 dark:text-red-400/70"
                            : alert.severity === "warning" ? "text-amber-600/80 dark:text-amber-400/70"
                            : "text-blue-600/80 dark:text-blue-400/70"
                          }`}>
                            {alert.message}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ── NEWS2 Breakdown (Smart Mode) ── */}
          {smartMode && news2 && !readOnly && (
            <div className="px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900/50 border border-gray-200 dark:border-zinc-800">
              <div className="flex items-center gap-1.5 mb-2">
                <Sparkles className="w-3.5 h-3.5 text-violet-500" />
                <span className="text-[0.6875rem] text-gray-700 dark:text-zinc-300" style={{ fontWeight: 600 }}>
                  NEWS2 — National Early Warning Score
                </span>
                <span className={`text-sm ml-auto ${news2.color}`} style={{ fontWeight: 700 }}>{news2.score}/20</span>
              </div>
              <div className="grid grid-cols-3 md:grid-cols-6 gap-2">
                {[
                  { label: "RR", value: respiratoryRate, score: getNews2Param("rr", rrN) },
                  { label: "SpO2", value: spo2 ? `${spo2}%` : "—", score: getNews2Param("spo2", spo2N) },
                  { label: "O₂ Supp", value: isOnSupplementalO2 ? "Yes" : "No", score: isOnSupplementalO2 ? 2 : 0 },
                  { label: "BP Sys", value: systolic || "—", score: getNews2Param("sys", sysN) },
                  { label: "Pulse", value: pulse || "—", score: getNews2Param("pulse", pulseN) },
                  { label: "Temp", value: temp || "—", score: getNews2Param("temp", tempN) },
                ].map((p) => (
                  <div key={p.label} className="text-center px-1.5 py-1.5 rounded bg-white dark:bg-black border border-gray-100 dark:border-zinc-800">
                    <div className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase" style={{ fontWeight: 500 }}>{p.label}</div>
                    <div className="text-[0.6875rem] text-gray-700 dark:text-zinc-300" style={{ fontWeight: 500 }}>{p.value || "—"}</div>
                    <div className={`text-[0.625rem] mt-0.5 ${
                      p.score === 0 ? "text-green-500" : p.score <= 1 ? "text-amber-500" : "text-red-500"
                    }`} style={{ fontWeight: 700 }}>
                      +{p.score}
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-2 text-[0.625rem] text-gray-400 dark:text-zinc-500 leading-relaxed">
                <span style={{ fontWeight: 500 }}>Risk:</span>{" "}
                {news2.score <= 4 ? "Low clinical risk — routine monitoring." : news2.score <= 6 ? "Medium risk — increase monitoring frequency, consider clinical review." : "High risk — urgent/emergency clinical review required."}
              </div>
            </div>
          )}

          {/* ── Notes ── */}
          <div>
            <h4 className="text-[0.6875rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider mb-2" style={{ fontWeight: 600 }}>
              Nursing Notes
            </h4>
            <Textarea
              placeholder="Any observations, patient complaints, or notes for the doctor..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="text-sm min-h-[60px]"
              disabled={readOnly}
            />
          </div>

          {/* ── Reference Ranges ── */}
          {!smartMode && (
            <div className="p-3 rounded-lg bg-blue-50/50 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/30">
              <div className="flex items-center gap-1.5 mb-2">
                <Info className="w-3.5 h-3.5 text-blue-500" />
                <span className="text-[0.6875rem] text-blue-700 dark:text-blue-300" style={{ fontWeight: 600 }}>
                  Normal Ranges (Adult)
                </span>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-1">
                {[
                  { label: "BP", range: "90-120 / 60-80 mmHg" },
                  { label: "Pulse", range: "60-100 bpm" },
                  { label: "Temp", range: "97.0-99.0 °F" },
                  { label: "SpO2", range: "95-100 %" },
                  { label: "Resp Rate", range: "12-20 /min" },
                  { label: "BMI", range: "18.5-24.9 kg/m²" },
                ].map((r) => (
                  <div key={r.label} className="flex items-center gap-2 text-[0.625rem]">
                    <span className="text-blue-600 dark:text-blue-400" style={{ fontWeight: 600, minWidth: 60 }}>{r.label}:</span>
                    <span className="text-blue-500/80 dark:text-blue-400/70">{r.range}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Recorded info (for existing vitals) */}
          {existingVitals?.recordedBy && (
            <div className="flex items-center gap-3 text-[0.6875rem] text-gray-400 dark:text-zinc-500 pt-2 border-t border-gray-100 dark:border-zinc-800">
              <span className="flex items-center gap-1"><User className="w-3 h-3" />{existingVitals.recordedBy}</span>
              <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{existingVitals.recordedAt}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        {!readOnly && (
          <div className="flex items-center justify-between px-5 py-3 border-t border-gray-200 dark:border-zinc-800 flex-shrink-0">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5 text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                <User className="w-3 h-3" />
                Recording as: <span style={{ fontWeight: 500 }} className="text-gray-600 dark:text-zinc-300">Nurse Anita Sharma</span>
              </div>
              {smartMode && news2 && (
                <Badge variant="outline" className={`text-[0.5625rem] px-1.5 py-0 ${news2.color} border-current/30 gap-1`}>
                  <Sparkles className="w-2.5 h-2.5" />
                  NEWS2: {news2.score} ({news2.risk})
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={onClose}
                className="h-8 text-xs px-3 border-gray-200 dark:border-zinc-700">
                Cancel
              </Button>
              <Button size="sm" onClick={handleSave}
                className="h-8 text-xs px-4 text-white gap-1.5"
                style={{ backgroundColor: validationIssues.some(i => i.type === "impossible") ? "#dc2626" : "var(--brand-primary)" }}
                disabled={validationIssues.some(i => i.type === "impossible")}
              >
                <Save className="w-3.5 h-3.5" />
                {validationIssues.some(i => i.type === "impossible") ? "Fix Errors" : existingVitals ? "Update Vitals" : "Save Vitals"}
              </Button>
            </div>
          </div>
        )}

        {readOnly && (
          <div className="flex items-center justify-end px-5 py-3 border-t border-gray-200 dark:border-zinc-800 flex-shrink-0">
            <Button variant="outline" size="sm" onClick={onClose}
              className="h-8 text-xs px-4 border-gray-200 dark:border-zinc-700">
              Close
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Helpers ──
function getTrendBP(sys: number, dia: number, prev: PreviousVitalsRecord | null): "up" | "down" | "stable" | "none" {
  if (!prev || !sys || !dia) return "none";
  const [pSys, pDia] = prev.bp.split("/").map(Number);
  const currMAP = (sys + 2 * dia) / 3;
  const prevMAP = (pSys + 2 * pDia) / 3;
  const diff = currMAP - prevMAP;
  if (Math.abs(diff) <= 3) return "stable";
  return diff > 0 ? "up" : "down";
}

function getNews2Param(type: string, value: number): number {
  if (!value) return 0;
  switch (type) {
    case "rr":
      if (value <= 8) return 3; if (value <= 11) return 1; if (value <= 20) return 0; if (value <= 24) return 2; return 3;
    case "spo2":
      if (value <= 91) return 3; if (value <= 93) return 2; if (value <= 95) return 1; return 0;
    case "sys":
      if (value <= 90) return 3; if (value <= 100) return 2; if (value <= 110) return 1; if (value <= 219) return 0; return 3;
    case "pulse":
      if (value <= 40) return 3; if (value <= 50) return 1; if (value <= 90) return 0; if (value <= 110) return 1; if (value <= 130) return 2; return 3;
    case "temp":
      if (value <= 95.0) return 3; if (value <= 96.8) return 1; if (value <= 100.4) return 0; if (value <= 102.2) return 1; return 2;
    default: return 0;
  }
}

// ── Vital Input Card ──
function VitalInputCard({
  label, icon: Icon, status, children, readOnly, trend, prevValue,
}: {
  label: string;
  icon: any;
  status: "normal" | "warning" | "critical" | "none";
  children: React.ReactNode;
  readOnly?: boolean;
  trend?: "up" | "down" | "stable" | "none";
  prevValue?: string;
}) {
  const sc = statusColors[status];

  return (
    <div className={`p-4 rounded-lg border transition-colors ${sc.border} ${status !== "none" ? sc.bg : "bg-white dark:bg-black"}`}>
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-1.5">
          <Icon className={`w-4 h-4 ${sc.text}`} />
          <Label className={`text-xs ${sc.text}`}>{label}</Label>
        </div>
        <div className="flex items-center gap-1.5">
          {/* Trend indicator */}
          {trend && trend !== "none" && (
            <span className="flex items-center gap-0.5">
              {trend === "up" ? <TrendingUp className="w-3 h-3 text-red-400" />
                : trend === "down" ? <TrendingDown className="w-3 h-3 text-blue-400" />
                : <Minus className="w-3 h-3 text-green-400" />}
            </span>
          )}
          {status !== "none" && (
            <div className="flex items-center gap-1">
              <span className={`w-1.5 h-1.5 rounded-full ${sc.dot}`} />
              <span className={`text-[0.5625rem] ${sc.text}`} style={{ fontWeight: 600 }}>
                {status === "normal" ? "Normal" : status === "warning" ? "Elevated" : "Critical"}
              </span>
            </div>
          )}
        </div>
      </div>
      {children}
      {/* Previous value hint */}
      {prevValue && (
        <div className="mt-1.5 text-[0.5625rem] text-gray-400 dark:text-zinc-600">
          prev: {prevValue}
        </div>
      )}
    </div>
  );
}

// ── Vitals Summary Badge (for queue cards) ──
export function VitalsSummaryBadge({
  vitals,
  compact = false,
}: {
  vitals: { bp?: string; pulse?: number; temp?: number; spo2?: number; weight?: number } | null;
  compact?: boolean;
}) {
  if (!vitals) {
    return (
      <Badge
        variant="outline"
        className="text-[0.5rem] px-1.5 py-0 border-amber-200 dark:border-amber-800 text-amber-600 dark:text-amber-400 bg-amber-500/10 gap-0.5"
      >
        <AlertTriangle className="w-2 h-2" />
        Vitals Pending
      </Badge>
    );
  }

  const checks = [];
  if (vitals.bp) {
    const [sys, dia] = vitals.bp.split("/").map(Number);
    checks.push(getVitalStatus("systolic", sys));
    checks.push(getVitalStatus("diastolic", dia));
  }
  if (vitals.pulse) checks.push(getVitalStatus("pulse", vitals.pulse));
  if (vitals.temp) checks.push(getVitalStatus("temp", vitals.temp));
  if (vitals.spo2) checks.push(getVitalStatus("spo2", vitals.spo2));

  const hasCritical = checks.includes("critical");
  const hasWarning = checks.includes("warning");

  if (compact) {
    return (
      <Badge
        variant="outline"
        className={`text-[0.5rem] px-1.5 py-0 gap-0.5 ${
          hasCritical
            ? "border-red-200 dark:border-red-800 text-red-500 bg-red-500/10"
            : hasWarning
              ? "border-amber-200 dark:border-amber-800 text-amber-600 dark:text-amber-400 bg-amber-500/10"
              : "border-green-200 dark:border-green-800 text-green-600 dark:text-green-400 bg-green-500/10"
        }`}
      >
        {hasCritical ? (
          <><AlertTriangle className="w-2 h-2" />Alert</>
        ) : hasWarning ? (
          <><AlertTriangle className="w-2 h-2" />Elevated</>
        ) : (
          <><CheckCircle2 className="w-2 h-2" />Vitals OK</>
        )}
      </Badge>
    );
  }

  return (
    <div className="flex items-center gap-2 flex-wrap">
      {vitals.bp && (
        <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
          <span style={{ fontWeight: 500 }}>BP</span> {vitals.bp}
        </span>
      )}
      {vitals.pulse && (
        <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
          <span style={{ fontWeight: 500 }}>P</span> {vitals.pulse}
        </span>
      )}
      {vitals.spo2 && (
        <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
          <span style={{ fontWeight: 500 }}>SpO2</span> {vitals.spo2}%
        </span>
      )}
    </div>
  );
}


