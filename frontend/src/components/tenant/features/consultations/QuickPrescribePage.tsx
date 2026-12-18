"use client";

/* eslint-disable @typescript-eslint/no-explicit-any, react/no-unescaped-entities, prefer-const */
// @ts-nocheck
import { useState, useRef, useCallback, useMemo, useEffect } from "react";
import {
  describeUnmatchedMedicines,
  findPharmacyMedicine,
  resolvePrescriptionMedicineId,
} from "@/components/tenant/features/consultations/pharmacy-medicine-match.helpers";
import { usePathname } from "next/navigation";
import {
  Search,
  X,
  Pill,
  Sparkles,
  CornerDownLeft,
  Clock,
  Calendar,
  Trash2,
  Copy,
  FileText,
  Printer,
  Save,
  AlertCircle,
  Phone,
  Hash,
  ClipboardList,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  Video,
  Mic,
  MicOff,
  Brain,
  PenLine,
  Plus,
  Wand2,
  SkipForward,
  Volume2,
  ShieldAlert,
  AlertTriangle,
  Info,
  XCircle,
  ChevronDown,
  ChevronUp,
  Activity,
  Apple,
  Dumbbell,
  CalendarClock,
  Heart,
  Check,
  Ban,
  RefreshCw,
  Play,
  Send,
  Eye,
  PenTool,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { HeaderDatePicker } from "@/components/tenant/dashboard/components/HeaderDatePicker";

import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  appointmentsService,
  type AppointmentConsultationListItem,
  type AppointmentPrescriptionBoardResponse,
  type AppointmentPrescriptionAiState,
  type AppointmentPrescriptionDetail,
} from "@/services/appointments.service";
import { openInlinePdf } from "@/lib/document-pdf";
import {
  pharmacyService,
  type PharmacyMedicineSuggestion,
} from "@/services/pharmacy.service";
import { PatientEducationCanvas } from "../../../components/PatientEducationCanvas";
import { useAiPrescriptionSession } from "./use-ai-prescription-session";
import { PrescriptionFulfilmentPanel } from "./components/PrescriptionFulfilmentPanel";
import { VoiceVisualizer, useVoiceVisualizer } from "react-voice-visualizer";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { MODAL_HEADER_BAND_CLASS, MODAL_HEADER_CLOSE_CLASS } from "@/components/ui/dialog";

// ── Types ──
interface Patient {
  id: string; name: string; email: string; phone: string; gender: string;
  dateOfBirth: string; age: number; bloodGroup: string; allergies: string[];
  medicalHistory: string[]; currentMedications: string[]; primaryDoctor: string;
  branch: string; lastVisit: string; totalVisits: number; status: string;
}

interface SessionPatient {
  consultationId: string; tokenNo: string; patientId: string; patientName: string;
  patientCode: string;
  patientAge: number; patientGender: string; chiefComplaint: string; type: string;
  mode: string; status: string; startTime: string | null; diagnosis: string[];
  prescriptions: number; vitals: any; patientData: Patient | null;
}

interface PrescriptionItem {
  id: string; medication: string; type: string; dosage: string; frequency: string;
  route: string; duration: string; instructions: string; quantity: string;
  refills: string; rawText?: string;
}

interface AiReportData {
  allergiesIdentified: Array<{ name: string; severity: string; source: string }>;
  symptomsDetected: Array<{
    symptom: string | null;
    severity: string;
    duration: string;
    relatedTo: string;
  }>;
  vitalsAssessment: Array<{
    parameter: string;
    value: string;
    unit: string;
    status: string;
    note: string;
  }>;
  diagnosisSummary: Array<{
    code: string;
    name: string;
    confidence: number;
    type: string;
  }>;
  medications: Array<{
    name: string;
    dosage: string;
    route: string;
    frequency: string;
    duration: string;
    timing: string;
    purpose: string;
    warnings: string[];
  }>;
  dietRecommendations: Array<{
    category: string;
    items: string[];
    avoid: string[];
    notes: string | null;
  }>;
  exerciseRecommendations: Array<{
    activity: string;
    frequency: string;
    duration: string;
    intensity: string;
    precaution: string;
  }>;
  followUp: {
    nextVisit: string;
    tests: string[];
    monitoring: string[];
    redFlags: string[];
  };
  precautions: Array<{
    category: string;
    items: string[];
  }>;
}

function normalizeAiReportData(raw: unknown): AiReportData | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }

  const value = raw as Record<string, any>;

  const normalizeArray = <T,>(input: unknown, mapper: (item: any) => T): T[] =>
    Array.isArray(input) ? input.map(mapper) : [];

  const followUpRaw =
    value.followUp && typeof value.followUp === "object" && !Array.isArray(value.followUp)
      ? value.followUp
      : {};

  return {
    allergiesIdentified: normalizeArray(value.allergiesIdentified, (item) => ({
      name: typeof item?.name === "string" ? item.name : "",
      severity: typeof item?.severity === "string" ? item.severity : "",
      source: typeof item?.source === "string" ? item.source : "",
    })),
    symptomsDetected: normalizeArray(value.symptomsDetected, (item) => ({
      symptom: typeof item?.symptom === "string" ? item.symptom : null,
      severity: typeof item?.severity === "string" ? item.severity : "",
      duration: typeof item?.duration === "string" ? item.duration : "",
      relatedTo: typeof item?.relatedTo === "string" ? item.relatedTo : "",
    })),
    vitalsAssessment: normalizeArray(value.vitalsAssessment, (item) => ({
      parameter: typeof item?.parameter === "string" ? item.parameter : "",
      value: typeof item?.value === "string" ? item.value : "",
      unit: typeof item?.unit === "string" ? item.unit : "",
      status: typeof item?.status === "string" ? item.status : "",
      note: typeof item?.note === "string" ? item.note : "",
    })),
    diagnosisSummary: normalizeArray(value.diagnosisSummary, (item) => ({
      code: typeof item?.code === "string" ? item.code : "",
      name: typeof item?.name === "string" ? item.name : "",
      confidence: typeof item?.confidence === "number" ? item.confidence : 0,
      type: typeof item?.type === "string" ? item.type : "",
    })),
    medications: normalizeArray(value.medications, (item) => ({
      name: typeof item?.name === "string" ? item.name : "",
      dosage: typeof item?.dosage === "string" ? item.dosage : "",
      route: typeof item?.route === "string" ? item.route : "",
      frequency: typeof item?.frequency === "string" ? item.frequency : "",
      duration: typeof item?.duration === "string" ? item.duration : "",
      timing: typeof item?.timing === "string" ? item.timing : "",
      purpose: typeof item?.purpose === "string" ? item.purpose : "",
      warnings: Array.isArray(item?.warnings) ? item.warnings.filter((w: unknown) => typeof w === "string") : [],
    })),
    dietRecommendations: normalizeArray(value.dietRecommendations, (item) => ({
      category: typeof item?.category === "string" ? item.category : "",
      items: Array.isArray(item?.items) ? item.items.filter((v: unknown) => typeof v === "string") : [],
      avoid: Array.isArray(item?.avoid) ? item.avoid.filter((v: unknown) => typeof v === "string") : [],
      notes: typeof item?.notes === "string" ? item.notes : null,
    })),
    exerciseRecommendations: normalizeArray(value.exerciseRecommendations, (item) => ({
      activity: typeof item?.activity === "string" ? item.activity : "",
      frequency: typeof item?.frequency === "string" ? item.frequency : "",
      duration: typeof item?.duration === "string" ? item.duration : "",
      intensity: typeof item?.intensity === "string" ? item.intensity : "",
      precaution: typeof item?.precaution === "string" ? item.precaution : "",
    })),
    followUp: {
      nextVisit: typeof followUpRaw.nextVisit === "string" ? followUpRaw.nextVisit : "",
      tests: Array.isArray(followUpRaw.tests) ? followUpRaw.tests.filter((v: unknown) => typeof v === "string") : [],
      monitoring: Array.isArray(followUpRaw.monitoring) ? followUpRaw.monitoring.filter((v: unknown) => typeof v === "string") : [],
      redFlags: Array.isArray(followUpRaw.redFlags) ? followUpRaw.redFlags.filter((v: unknown) => typeof v === "string") : [],
    },
    precautions: normalizeArray(value.precautions, (item) => ({
      category: typeof item?.category === "string" ? item.category : "",
      items: Array.isArray(item?.items) ? item.items.filter((v: unknown) => typeof v === "string") : [],
    })),
  };
}

interface ManualAdvisoryState {
  dietInclude: string[];
  dietAvoid: string[];
  dietNotes: string;
  exercises: { activity: string; detail: string }[];
  followUpDate: string;
  followUpTests: string[];
  followUpMonitoring: string[];
  precautions: string[];
  redFlags: string[];
}

function createEmptyManualAdvisory(): ManualAdvisoryState {
  return {
    dietInclude: [],
    dietAvoid: [],
    dietNotes: "",
    exercises: [],
    followUpDate: "",
    followUpTests: [],
    followUpMonitoring: [],
    precautions: [],
    redFlags: [],
  };
}

function hasManualAdvisoryContent(advisory: ManualAdvisoryState): boolean {
  return advisory.dietInclude.length > 0 ||
    advisory.dietAvoid.length > 0 ||
    advisory.dietNotes !== "" ||
    advisory.exercises.length > 0 ||
    advisory.followUpDate !== "" ||
    advisory.followUpTests.length > 0 ||
    advisory.followUpMonitoring.length > 0 ||
    advisory.precautions.length > 0 ||
    advisory.redFlags.length > 0;
}

function toIsoDateOrEmpty(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return "";
  }

  const isoDateMatch = trimmed.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoDateMatch?.[1]) {
    return isoDateMatch[1];
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }

  return "";
}

function mapAiReportToManualAdvisory(report: AiReportData): ManualAdvisoryState {
  const primaryDiet = report.dietRecommendations[0];
  return {
    dietInclude: primaryDiet?.items ?? [],
    dietAvoid: primaryDiet?.avoid ?? [],
    dietNotes: primaryDiet?.notes ?? "",
    exercises: report.exerciseRecommendations.map((exercise) => ({
      activity: exercise.activity,
      detail: `${exercise.frequency}, ${exercise.duration} (${exercise.intensity})${exercise.precaution ? ` — ${exercise.precaution}` : ""}`,
    })),
    followUpDate: toIsoDateOrEmpty(report.followUp.nextVisit),
    followUpTests: report.followUp.tests ?? [],
    followUpMonitoring: report.followUp.monitoring ?? [],
    precautions: report.precautions.flatMap((group) => group.items),
    redFlags: report.followUp.redFlags ?? [],
  };
}

// ── Fallback logged-in doctor ──
const fallbackDoctor = {
  id: "s1", name: "Dr. Rajesh Kumar", speciality: "Cardiology",
  branch: "Klinivate MG Road", avatar: "RK", status: "available" as const,
};

// ── Additional mock session patients (for demo richness) ──
type PharmacyLookupMedication = PharmacyMedicineSuggestion;

// ── Clinical Safety: Drug Interaction Database ──
type AlertSeverity = "critical" | "warning" | "info";

interface ClinicalAlert {
  id: string;
  severity: AlertSeverity;
  type: "interaction" | "allergy" | "duplicate" | "contraindication";
  title: string;
  description: string;
  medications: string[];
  recommendation: string;
}

const drugInteractions: {
  drugs: [string, string];
  severity: AlertSeverity;
  effect: string;
  recommendation: string;
}[] = [
  { drugs: ["Aspirin", "Clopidogrel"], severity: "warning", effect: "Increased bleeding risk — dual antiplatelet therapy", recommendation: "Monitor for signs of bleeding. Ensure this combination is intentional for ACS/stent." },
  { drugs: ["Aspirin", "Heparin"], severity: "critical", effect: "High bleeding risk — antiplatelet + anticoagulant", recommendation: "Avoid unless clinically indicated. Monitor PT/INR closely." },
  { drugs: ["Aspirin", "Ibuprofen"], severity: "warning", effect: "Ibuprofen may reduce cardioprotective effect of Aspirin", recommendation: "Take Aspirin 30 min before Ibuprofen, or use alternative NSAID." },
  { drugs: ["Metformin", "Enalapril"], severity: "info", effect: "ACE inhibitors may enhance hypoglycemic effect of Metformin", recommendation: "Monitor blood glucose more frequently during initial co-administration." },
  { drugs: ["Amlodipine", "Metoprolol"], severity: "info", effect: "Additive hypotensive and bradycardic effect", recommendation: "Monitor heart rate and blood pressure. Dose adjustment may be needed." },
  { drugs: ["Amlodipine", "Metoprolol Succinate"], severity: "info", effect: "Additive hypotensive and bradycardic effect", recommendation: "Monitor heart rate and blood pressure closely." },
  { drugs: ["Losartan", "Enalapril"], severity: "critical", effect: "Dual RAAS blockade — increased risk of hyperkalemia, renal failure, hypotension", recommendation: "Avoid combination. Use only one RAAS inhibitor." },
  { drugs: ["Losartan", "Telmisartan"], severity: "critical", effect: "Dual ARB therapy — no additional benefit, increased adverse effects", recommendation: "Use only one ARB. This combination is contraindicated." },
  { drugs: ["Enalapril", "Telmisartan"], severity: "critical", effect: "ACE inhibitor + ARB — dual RAAS blockade contraindicated", recommendation: "Choose one agent. Combination increases renal/hyperkalemia risk." },
  { drugs: ["Omeprazole", "Clopidogrel"], severity: "warning", effect: "Omeprazole reduces Clopidogrel activation via CYP2C19 inhibition", recommendation: "Switch to Pantoprazole which has less CYP2C19 interaction." },
  { drugs: ["Metformin", "Glimepiride"], severity: "info", effect: "Additive hypoglycemic effect — increased risk of hypoglycemia", recommendation: "Monitor blood glucose closely. Educate patient on hypoglycemia symptoms." },
  { drugs: ["Escitalopram", "Ondansetron"], severity: "warning", effect: "Both prolong QT interval — risk of cardiac arrhythmia", recommendation: "Consider ECG monitoring. Avoid if patient has QT prolongation history." },
  { drugs: ["Diclofenac", "Ibuprofen"], severity: "critical", effect: "Duplicate NSAIDs — no additional efficacy, doubled GI/renal risk", recommendation: "Never combine two NSAIDs. Choose one and add gastroprotection." },
  { drugs: ["Diclofenac", "Aspirin"], severity: "warning", effect: "NSAID + Aspirin increases GI bleeding risk significantly", recommendation: "Add PPI gastroprotection. Monitor for GI symptoms." },
  { drugs: ["Heparin", "Clopidogrel"], severity: "warning", effect: "Anticoagulant + antiplatelet — significantly increased bleeding risk", recommendation: "Only combine if clinically essential. Close monitoring required." },
  { drugs: ["Levothyroxine", "Calcium + Vit D3"], severity: "warning", effect: "Calcium reduces Levothyroxine absorption by up to 60%", recommendation: "Separate doses by at least 4 hours. Take Levothyroxine on empty stomach." },
  { drugs: ["Pregabalin", "Escitalopram"], severity: "info", effect: "Additive CNS depression — increased sedation and dizziness", recommendation: "Warn patient about drowsiness. Avoid driving initially." },
  { drugs: ["Nitroglycerin", "Amlodipine"], severity: "warning", effect: "Additive vasodilation — risk of severe hypotension", recommendation: "Monitor BP closely. Start with lower doses." },
  { drugs: ["Metoprolol", "Salbutamol"], severity: "info", effect: "Beta-blocker may reduce bronchodilator effect of Salbutamol", recommendation: "Use cardioselective beta-blocker. Monitor respiratory response." },
  { drugs: ["Metoprolol Succinate", "Salbutamol"], severity: "info", effect: "Beta-blocker may reduce bronchodilator effect", recommendation: "Monitor respiratory response in asthmatic patients." },
];

// Allergy cross-reference: allergy keyword → medications to flag
const allergyCrossRef: { allergyKeywords: string[]; medications: string[]; crossAllergyNote: string }[] = [
  { allergyKeywords: ["penicillin", "amoxicillin", "ampicillin"], medications: ["Amoxicillin"], crossAllergyNote: "Penicillin-class allergy. ~10% cross-reactivity with cephalosporins." },
  { allergyKeywords: ["sulfa", "sulfonamide", "sulfamethoxazole"], medications: ["Glimepiride", "Thiocolchicoside"], crossAllergyNote: "Sulfonamide allergy — potential cross-reactivity with sulfa-containing drugs." },
  { allergyKeywords: ["nsaid", "aspirin", "ibuprofen", "diclofenac"], medications: ["Aspirin", "Ibuprofen", "Diclofenac"], crossAllergyNote: "NSAID sensitivity — risk of bronchospasm, urticaria, angioedema." },
  { allergyKeywords: ["ace inhibitor", "enalapril", "ramipril", "lisinopril"], medications: ["Enalapril"], crossAllergyNote: "ACE inhibitor allergy — risk of angioedema. Consider ARB alternative." },
  { allergyKeywords: ["statin", "atorvastatin", "rosuvastatin"], medications: ["Atorvastatin"], crossAllergyNote: "Statin hypersensitivity — risk of myopathy/rhabdomyolysis." },
  { allergyKeywords: ["beta blocker", "metoprolol", "atenolol"], medications: ["Metoprolol", "Metoprolol Succinate"], crossAllergyNote: "Beta-blocker sensitivity — may worsen bronchospasm in asthmatics." },
  { allergyKeywords: ["morphine", "opioid", "codeine"], medications: ["Cough Syrup (Dextromethorphan)"], crossAllergyNote: "Opioid class sensitivity — Dextromethorphan is structurally related." },
  { allergyKeywords: ["iodine", "contrast"], medications: ["Ciprofloxacin Eye Drops"], crossAllergyNote: "Some fluoroquinolones may cause reactions in iodine-sensitive patients (rare)." },
];

// Drug class groupings for duplicate therapy detection
const drugClasses: { className: string; members: string[] }[] = [
  { className: "NSAIDs", members: ["Diclofenac", "Ibuprofen", "Aspirin"] },
  { className: "PPIs (Proton Pump Inhibitors)", members: ["Omeprazole", "Pantoprazole"] },
  { className: "ACE Inhibitors", members: ["Enalapril"] },
  { className: "ARBs (Angiotensin II Blockers)", members: ["Losartan", "Telmisartan"] },
  { className: "Beta-Blockers", members: ["Metoprolol", "Metoprolol Succinate"] },
  { className: "Calcium Channel Blockers", members: ["Amlodipine", "Nitroglycerin"] },
  { className: "Sulfonylureas", members: ["Glimepiride"] },
  { className: "Biguanides", members: ["Metformin"] },
  { className: "Antihistamines", members: ["Cetirizine"] },
  { className: "SSRIs", members: ["Escitalopram"] },
  { className: "H2 Blockers", members: ["Ranitidine"] },
  { className: "Antiemetics", members: ["Ondansetron", "Domperidone"] },
  { className: "Analgesics (Paracetamol)", members: ["Paracetamol", "Dolo"] },
];

const freqMap: Record<string, string> = {
  "1-0-0": "Once daily (morning)", "0-0-1": "Once daily (night)", "1-0-1": "Twice daily",
  "1-1-1": "Three times daily", "1-1-1-1": "Four times daily", "0-1-0": "Once daily (afternoon)",
  "SOS": "As needed (PRN)", "OD": "Once daily", "BD": "Twice daily", "TDS": "Three times daily",
  "QDS": "Four times daily", "Q12H": "Every 12 hours", "Q8H": "Every 8 hours", "Q6H": "Every 6 hours",
  "HS": "At bedtime", "AC": "Before meals", "PC": "After meals", "STAT": "Immediately",
};

const typeShortMap: Record<string, string> = {
  tab: "Tablet", tablet: "Tablet", cap: "Capsule", capsule: "Capsule",
  syp: "Syrup", syrup: "Syrup", inj: "Injection", injection: "Injection",
  drops: "Drops", drop: "Drops", oint: "Ointment", ointment: "Ointment",
  cream: "Cream", inh: "Inhaler", inhaler: "Inhaler", patch: "Patch",
  powder: "Powder", supp: "Suppository",
};

const prescriptionTemplates = [
  { id: "tpl-1", name: "Common Cold / Viral Fever", icon: "ðŸ¤’", items: ["Tab Paracetamol 650mg 1-1-1 x 3 days - After meals", "Tab Cetirizine 10mg 0-0-1 x 5 days - At bedtime", "Syp Cough Syrup (Dextromethorphan) 5ml 1-1-1 x 3 days"] },
  { id: "tpl-2", name: "Hypertension + Diabetes", icon: "❤️", items: ["Tab Amlodipine 5mg 1-0-0 x 30 days", "Tab Metformin 500mg 1-0-1 x 30 days - After meals", "Tab Atorvastatin 20mg 0-0-1 x 30 days - At bedtime"] },
  { id: "tpl-3", name: "Pain / Inflammation", icon: "ðŸ’Š", items: ["Tab Diclofenac 50mg 1-0-1 x 5 days - After meals", "Tab Pantoprazole 40mg 1-0-0 x 5 days - Before breakfast", "Cap Thiocolchicoside 4mg 1-0-1 x 5 days - After meals"] },
  { id: "tpl-4", name: "Acidity / GERD", icon: "ðŸ”¥", items: ["Tab Pantoprazole 40mg 1-0-0 x 14 days - Before breakfast", "Tab Domperidone 10mg 1-1-1 x 7 days - Before meals"] },
  { id: "tpl-5", name: "Antibiotic Course", icon: "ðŸ¦ ", items: ["Tab Azithromycin 500mg 1-0-0 x 3 days", "Tab Paracetamol 650mg 1-1-1 x 3 days - After meals", "Cap Omeprazole 20mg 1-0-0 x 5 days - Before breakfast"] },
];

const statusConfig: Record<string, { bg: string; text: string; dot: string; label: string }> = {
  "In-Progress": { bg: "bg-blue-500/10", text: "text-blue-600 dark:text-blue-400", dot: "bg-blue-500", label: "With Doctor" },
  "Checked-In":  { bg: "bg-teal-500/10", text: "text-teal-600 dark:text-teal-400", dot: "bg-teal-500", label: "Checked-In" },
  "Waiting":     { bg: "bg-amber-500/10", text: "text-amber-600 dark:text-amber-400", dot: "bg-amber-500", label: "Waiting" },
  "Completed":   { bg: "bg-green-500/10", text: "text-green-600 dark:text-green-400", dot: "bg-green-500", label: "Done" },
  "Cancelled":   { bg: "bg-red-500/10", text: "text-red-500 dark:text-red-400", dot: "bg-red-500", label: "Cancelled" },
  "No-Show":     { bg: "bg-gray-500/10", text: "text-gray-500 dark:text-zinc-400", dot: "bg-gray-400", label: "No-Show" },
};

const statusOrder: Record<string, number> = {
  "In-Progress": 0, "Checked-In": 1, "Waiting": 2, "Completed": 3, "Cancelled": 4, "No-Show": 5,
};

function formatDateKey(date: Date) {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDateHeader(date: Date) {
  return date.toLocaleDateString("en-IN", {
    weekday: "short",
    month: "short",
    day: "2-digit",
    year: "numeric",
  });
}

function isSameDate(left: Date, right: Date) {
  return left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate();
}

function mapAppointmentStatusToSessionStatus(
  status: AppointmentPrescriptionDetail["context"]["status"],
): SessionPatient["status"] {
  switch (status) {
    case "scheduled":
      return "Waiting";
    case "checked_in":
      return "Checked-In";
    case "in_consultation":
      return "In-Progress";
    case "completed":
      return "Completed";
    case "cancelled":
      return "Cancelled";
    case "no_show":
      return "No-Show";
    default:
      return "Waiting";
  }
}

function mapPrescriptionDetailToSessionPatient(
  detail: AppointmentPrescriptionDetail,
): SessionPatient {
  return {
    consultationId: detail.context.appointmentId,
    tokenNo: detail.context.tokenNumber || "—",
    patientId: detail.patient.patientId,
    patientCode: detail.patient.patientNumber,
    patientName: detail.patient.patientName,
    patientAge: detail.patient.patientAge ?? 0,
    patientGender: detail.patient.patientGender || "Unknown",
    chiefComplaint: detail.context.chiefComplaint || "",
    type: detail.context.visitType || "New Visit",
    mode: detail.context.visitType === "Teleconsultation" ? "Video" : "In-Person",
    status: mapAppointmentStatusToSessionStatus(detail.context.status),
    startTime: detail.context.startTime,
    diagnosis: detail.diagnosis ?? [],
    prescriptions: detail.context.prescriptionCount || 0,
    vitals: detail.context.vitalsSummary
      ? {
          bp: detail.context.vitalsSummary.bp,
          pulse: detail.context.vitalsSummary.pulse,
          temp: detail.context.vitalsSummary.temp,
          spo2: detail.context.vitalsSummary.spo2,
          weight: detail.context.vitalsSummary.weight,
          height: detail.context.vitalsSummary.height,
        }
      : null,
    patientData: {
      id: detail.patient.patientId,
      name: detail.patient.patientName,
      email: detail.patient.email || "",
      phone: detail.patient.phone || "",
      gender: detail.patient.patientGender || "",
      dateOfBirth: "",
      age: detail.patient.patientAge ?? 0,
      bloodGroup: detail.patient.bloodGroup || "",
      allergies: detail.patient.allergies || [],
      medicalHistory: detail.patient.medicalHistory || [],
      currentMedications: detail.patient.currentMedications || [],
      primaryDoctor: detail.context.doctorName,
      branch: detail.context.branchName,
      lastVisit: "",
      totalVisits: 0,
      status: mapAppointmentStatusToSessionStatus(detail.context.status),
    },
  };
}

const medTypes = ["Tablet", "Capsule", "Syrup", "Injection", "Drops", "Cream", "Ointment", "Inhaler", "Patch", "Powder"];
const routeOptions = ["Oral", "IV", "IM", "Subcutaneous", "Topical", "Inhalation", "Sublingual", "Rectal", "Ophthalmic"];
const freqOptions = Object.entries(freqMap).map(([k, v]) => ({ value: k, label: `${k} — ${v}` }));

type PrescribeMode = "smart" | "manual" | "ai" | "history";

// ── AI mock transcript sentences ──
export function QuickPrescribePage() {
  const pathname = usePathname();
  const { isHeaderPinned, setIsHeaderPinned, navigateTo, activeBranch } = useTenantDashboardContext();

  const smartInputRef = useRef<HTMLInputElement>(null);
  const [boardData, setBoardData] = useState<AppointmentPrescriptionBoardResponse | null>(null);
  const [boardLoading, setBoardLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [directRoutePatient, setDirectRoutePatient] = useState<SessionPatient | null>(null);
  const [directRouteLoading, setDirectRouteLoading] = useState(false);
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const appointmentDate = useMemo(() => formatDateKey(selectedDate), [selectedDate]);
  const isToday = useMemo(() => isSameDate(selectedDate, new Date()), [selectedDate]);
  const selectedDateLabel = useMemo(() => formatDateHeader(selectedDate), [selectedDate]);

  // ── Build session patients ──
  const sessionPatients = useMemo((): SessionPatient[] => {
    return (boardData?.items ?? [])
      .map((item) => ({
        consultationId: item.appointmentId,
        tokenNo: item.tokenNumber || "—",
        patientId: item.patientId,
        patientCode: item.patientNumber,
        patientName: item.patientName,
        patientAge: item.patientAge ?? 0,
        patientGender: item.patientGender || "Unknown",
        chiefComplaint: item.chiefComplaint || "",
        type: item.type || "New Visit",
        mode: item.mode,
        status: item.statusLabel,
        startTime: item.startTime,
        diagnosis: item.diagnosis || [],
        prescriptions: item.prescriptions || 0,
        vitals: item.vitalsSummary
          ? {
              bp: item.vitalsSummary.bp,
              pulse: item.vitalsSummary.pulse,
              temp: item.vitalsSummary.temp,
              spo2: item.vitalsSummary.spo2,
              weight: item.vitalsSummary.weight,
              height: item.vitalsSummary.height,
            }
          : null,
        patientData: {
          id: item.patient.patientId,
          name: item.patient.patientName,
          email: item.patient.email || "",
          phone: item.patient.phone || "",
          gender: item.patient.patientGender || "",
          dateOfBirth: "",
          age: item.patient.patientAge ?? 0,
          bloodGroup: item.patient.bloodGroup || "",
          allergies: item.patient.allergies || [],
          medicalHistory: item.patient.medicalHistory || [],
          currentMedications: item.patient.currentMedications || [],
          primaryDoctor: boardData?.doctor.name || "",
          branch: boardData?.doctor.branch || "",
          lastVisit: "",
          totalVisits: 0,
          status: item.statusLabel,
        },
      }))
      .sort((a, b) => (statusOrder[a.status] ?? 99) - (statusOrder[b.status] ?? 99));
  }, [boardData]);

  const selectedConsultationIdFromRoute = useMemo(() => {
    const match = pathname?.match(/\/opd\/prescriptions\/([^/?#]+)/);
    return match?.[1] ? decodeURIComponent(match[1]) : null;
  }, [pathname]);
  const routePatientInSession = useMemo(
    () =>
      selectedConsultationIdFromRoute
        ? sessionPatients.find((patient) => patient.consultationId === selectedConsultationIdFromRoute) ?? null
        : null,
    [selectedConsultationIdFromRoute, sessionPatients],
  );
  const shouldResolveDirectRoutePatient = Boolean(
    selectedConsultationIdFromRoute && !routePatientInSession,
  );
  const selectedSessionPatient = useMemo(
    () => routePatientInSession ?? directRoutePatient,
    [directRoutePatient, routePatientInSession],
  );

  const sessionStats = useMemo(() => {
    const total = boardData?.summary.total ?? sessionPatients.length;
    const active = boardData?.summary.active ?? sessionPatients.filter((p) => ["In-Progress", "Checked-In", "Waiting"].includes(p.status)).length;
    const completed = boardData?.summary.completed ?? sessionPatients.filter((p) => p.status === "Completed").length;
    return { total, active, completed };
  }, [boardData, sessionPatients]);

  // ── View state ──
  const selectedPatient = selectedSessionPatient?.patientData || null;
  const [sessionSearch, setSessionSearch] = useState("");
  const debouncedSessionSearch = useDebouncedValue(sessionSearch, 300);
  const [prescribeMode, setPrescribeMode] = useState<PrescribeMode>("smart");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyRows, setHistoryRows] = useState<AppointmentConsultationListItem[]>([]);

  const filteredSession = useMemo(() => sessionPatients, [sessionPatients]);

  const currentPatientHistoryRows = useMemo(
    () =>
      historyRows.filter((row) => row.patientId === selectedSessionPatient?.patientId),
    [historyRows, selectedSessionPatient?.patientId],
  );

  // ── Prescription state ──
  const [items, setItems] = useState<PrescriptionItem[]>([]);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [inlineEditId, setInlineEditId] = useState<string | null>(null);
  const [inlineEditData, setInlineEditData] = useState<Partial<PrescriptionItem>>({});
  const [inlineMedSearch, setInlineMedSearch] = useState("");
  const [inlineMedFocused, setInlineMedFocused] = useState(false);
  const [inlineDosageFocused, setInlineDosageFocused] = useState(false);
  const [inlineFreqFocused, setInlineFreqFocused] = useState(false);
  const [inlineSmartText, setInlineSmartText] = useState("");
  const [inlineSmartChipIdx, setInlineSmartChipIdx] = useState(0);
  const inlineSmartRef = useRef<HTMLInputElement>(null);
  const [additionalNotes, setAdditionalNotes] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  // ── Manual Clinical Advisory state ──
  const [advisoryOpen, setAdvisoryOpen] = useState(false);
  const [showCompiledAdvisoryView, setShowCompiledAdvisoryView] = useState(false);
  const [manualAdvisory, setManualAdvisory] = useState<ManualAdvisoryState>(
    createEmptyManualAdvisory(),
  );
  const hasManualAdvisory = hasManualAdvisoryContent(manualAdvisory);
  const [savedSuccess, setSavedSuccess] = useState(false);
  // The pharmacy panel only means something once the prescription is signed.
  const [savedPrescriptionStatus, setSavedPrescriptionStatus] = useState<AppointmentPrescriptionDetail["context"]["prescriptionStatus"] | null>(null);
  const [fulfilmentRefreshKey, setFulfilmentRefreshKey] = useState(0);
  const [showPreview, setShowPreview] = useState(false);
  const [showEducationCanvas, setShowEducationCanvas] = useState(false);
  const currentDoctor = useMemo(() => ({
    id: boardData?.doctor.id || fallbackDoctor.id,
    name: boardData?.doctor.name || fallbackDoctor.name,
    speciality: boardData?.doctor.speciality || fallbackDoctor.speciality,
    branch: boardData?.doctor.branch || fallbackDoctor.branch,
    avatar: boardData?.doctor.avatar || fallbackDoctor.avatar,
    status: boardData?.doctor.status || fallbackDoctor.status,
  }), [boardData]);
  const savedMap = useMemo(
    () =>
      Object.fromEntries(
        sessionPatients
          .filter((patient) => patient.prescriptions > 0)
          .map((patient) => [patient.consultationId, patient.prescriptions]),
      ),
    [sessionPatients],
  );
  void boardLoading;
  void detailLoading;

  useEffect(() => {
    let active = true;

    async function loadBoard() {
      try {
        setBoardLoading(true);
        const response = await appointmentsService.getPrescriptionBoard({
          branchId: activeBranch?.id,
          appointmentDate,
          search: debouncedSessionSearch.trim() || undefined,
        });
        if (!active) return;
        setBoardData(response);
      } catch (error) {
        if (!active) return;
        toast.error(error instanceof Error ? error.message : "Failed to load quick prescribe board");
        setBoardData(null);
      } finally {
        if (active) {
          setBoardLoading(false);
        }
      }
    }

    void loadBoard();
    return () => {
      active = false;
    };
  }, [activeBranch?.id, appointmentDate, debouncedSessionSearch]);

  useEffect(() => {
    let active = true;

    async function loadDirectRoutePatient() {
      if (!selectedConsultationIdFromRoute) {
        setDirectRoutePatient(null);
        setDirectRouteLoading(false);
        return;
      }

      if (routePatientInSession) {
        setDirectRoutePatient(null);
        setDirectRouteLoading(false);
        return;
      }

      try {
        setDirectRouteLoading(true);
        const detail = await appointmentsService.getAppointmentPrescription(
          selectedConsultationIdFromRoute,
        );
        if (!active) return;
        setDirectRoutePatient(mapPrescriptionDetailToSessionPatient(detail));
      } catch {
        if (!active) return;
        setDirectRoutePatient(null);
        toast.error("Prescription session not found");
        navigateTo("/opd/prescriptions", { replace: true });
      } finally {
        if (active) {
          setDirectRouteLoading(false);
        }
      }
    }

    void loadDirectRoutePatient();

    return () => {
      active = false;
    };
  }, [navigateTo, routePatientInSession, selectedConsultationIdFromRoute]);

  useEffect(() => {
    let active = true;

    const loadMedicines = async () => {
      try {
        const meds = await pharmacyService.listMedicineSuggestions({ limit: 500 });
        if (!active) return;
        setMedicationDB(meds.filter((item) => item.isActive));
      } catch {
        if (!active) return;
        setMedicationDB([]);
      }
    };

    void loadMedicines();

    return () => {
      active = false;
    };
  }, []);

  // ── Smart inline autocomplete state ──
  const [smartInput, setSmartInput] = useState("");
  const [smartChipIdx, setSmartChipIdx] = useState(0);
  const [medicationDB, setMedicationDB] = useState<PharmacyLookupMedication[]>([]);
  const [resolvedMed, setResolvedMed] = useState<PharmacyLookupMedication | null>(null);

  // ── Manual form state ──
  const [manMedication, setManMedication] = useState("");
  const [manType, setManType] = useState("Tablet");
  const [manDosage, setManDosage] = useState("");
  const [manFrequency, setManFrequency] = useState("1-0-0");
  const [manRoute, setManRoute] = useState("Oral");
  const [manDuration, setManDuration] = useState("");
  const [manInstructions, setManInstructions] = useState("");

  // ── AI state ──
  const aiTranscriptRef = useRef<HTMLDivElement>(null);
  const aiSession = useAiPrescriptionSession(
    selectedSessionPatient?.consultationId ?? null,
  );
  const aiRecording = aiSession.isRecording;
  const aiSessionMode = aiSession.mode;
  const aiTranscript = aiSession.transcriptLines;
  const aiDisplayEntries = aiSession.displayEntries;
  const aiProcessing = aiSession.isProcessing;
  const aiSuggestions = aiSession.suggestions;
  const aiElapsed = aiSession.elapsedSeconds;
  const aiAudioQuality = aiSession.audioQuality;
  const aiAudioTestRecording = aiSession.audioTestRecording;
  const aiAudioTestProcessedRecording = aiSession.audioTestProcessedRecording;
  const aiErrorMessage = aiSession.errorMessage;
  const aiHasRetriableRecording = aiSession.hasRetriableRecording;
  const aiPlaybackRecording = aiSession.playbackRecording;
  const aiBackgroundMessage = aiSession.backgroundMessage;
  const resetAiSession = aiSession.reset;
  const hydrateAiSession = aiSession.hydrate;
  const aiVoiceVisualizer = useVoiceVisualizer({
    shouldHandleBeforeUnload: false,
  });

  // ── AI Full Report state ──
  const [aiReportGenerating, setAiReportGenerating] = useState(false);
  const [aiReportProgress, setAiReportProgress] = useState(0);
  const [aiReportStep, setAiReportStep] = useState("");
  const [aiReportReady, setAiReportReady] = useState(false);
  const [restoredAiReportData, setRestoredAiReportData] = useState<AiReportData | null>(null);
  const [aiReportSections, setAiReportSections] = useState<Record<string, boolean>>({
    allergies: true, symptoms: true, vitals: true, medications: true,
    diet: true, exercise: true, followUp: true, precautions: true,
  });
  const showAiDeepReportPanel = false;

  // ── Clinical Safety Alerts ──
  const [dismissedAlerts, setDismissedAlerts] = useState<Set<string>>(new Set());
  const [alertsExpanded, setAlertsExpanded] = useState(true);

  const clinicalAlerts = useMemo((): ClinicalAlert[] => {
    if (items.length === 0) return [];
    const alerts: ClinicalAlert[] = [];
    const medNames = items.map((i) => i.medication);

    // 1. Drug-Drug Interactions
    for (const interaction of drugInteractions) {
      const [drugA, drugB] = interaction.drugs;
      const hasA = medNames.some((m) => m.toLowerCase() === drugA.toLowerCase());
      const hasB = medNames.some((m) => m.toLowerCase() === drugB.toLowerCase());
      if (hasA && hasB) {
        alerts.push({
          id: `ddi-${drugA}-${drugB}`,
          severity: interaction.severity,
          type: "interaction",
          title: `${drugA} + ${drugB}`,
          description: interaction.effect,
          medications: [drugA, drugB],
          recommendation: interaction.recommendation,
        });
      }
    }

    // 2. Allergy Cross-Check
    if (selectedPatient && selectedPatient.allergies.length > 0) {
      const patientAllergies = selectedPatient.allergies.map((a) => a.toLowerCase());
      for (const ref of allergyCrossRef) {
        const hasMatchingAllergy = ref.allergyKeywords.some((kw) =>
          patientAllergies.some((pa) => pa.includes(kw) || kw.includes(pa))
        );
        if (hasMatchingAllergy) {
          for (const med of ref.medications) {
            if (medNames.some((m) => m.toLowerCase() === med.toLowerCase())) {
              alerts.push({
                id: `allergy-${med}`,
                severity: "critical",
                type: "allergy",
                title: `Allergy Alert: ${med}`,
                description: ref.crossAllergyNote,
                medications: [med],
                recommendation: `Patient has documented allergy. Consider alternative medication.`,
              });
            }
          }
        }
      }
    }

    // 3. Duplicate Therapy Detection
    for (const cls of drugClasses) {
      const prescribed = medNames.filter((m) =>
        cls.members.some((member) => member.toLowerCase() === m.toLowerCase())
      );
      if (prescribed.length > 1) {
        // Check if these are already flagged as a known interaction
        const alreadyFlagged = alerts.some(
          (a) => a.type === "interaction" && prescribed.every((p) => a.medications.some((am) => am.toLowerCase() === p.toLowerCase()))
        );
        if (!alreadyFlagged) {
          alerts.push({
            id: `dup-${cls.className}`,
            severity: "warning",
            type: "duplicate",
            title: `Duplicate ${cls.className}`,
            description: `Multiple ${cls.className} prescribed: ${prescribed.join(", ")}. This may increase side effects without additional therapeutic benefit.`,
            medications: prescribed,
            recommendation: `Review if both medications are necessary. Consider using a single agent.`,
          });
        }
      }
    }

    return alerts;
  }, [items, selectedPatient]);

  const activeAlerts = useMemo(
    () => clinicalAlerts.filter((a) => !dismissedAlerts.has(a.id)),
    [clinicalAlerts, dismissedAlerts]
  );

  const dismissAlert = (alertId: string) => {
    setDismissedAlerts((prev) => new Set([...prev, alertId]));
  };

  const criticalCount = activeAlerts.filter((a) => a.severity === "critical").length;
  const warningCount = activeAlerts.filter((a) => a.severity === "warning").length;
  const infoCount = activeAlerts.filter((a) => a.severity === "info").length;

  // ── AI Report Generation ──
  const generateAiReport = useCallback(() => {
    if (!restoredAiReportData) {
      toast.error("AI report is not available yet");
      return;
    }
    setAiReportGenerating(false);
    setAiReportReady(true);
    setAiReportProgress(100);
    setAiReportStep("Completed");
    toast.success("AI Prescription report ready");
  }, [restoredAiReportData]);

  const toggleReportSection = (key: string) => {
    setAiReportSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const displayAiReportData = useMemo<AiReportData | null>(
    () => restoredAiReportData,
    [restoredAiReportData],
  );

  useEffect(() => {
    if (prescribeMode !== "ai" || !displayAiReportData) {
      return;
    }

    setManualAdvisory(mapAiReportToManualAdvisory(displayAiReportData));
    setShowCompiledAdvisoryView(true);
  }, [displayAiReportData, prescribeMode]);

  useEffect(() => {
    if (!aiErrorMessage) {
      return;
    }

    toast.error(aiErrorMessage);
  }, [aiErrorMessage]);

  useEffect(() => {
    if (prescribeMode !== "ai") {
      if (aiVoiceVisualizer.isRecordingInProgress) {
        aiVoiceVisualizer.stopRecording();
      }
      if (!aiVoiceVisualizer.isCleared) {
        aiVoiceVisualizer.clearCanvas();
      }
      return;
    }

    if (aiRecording) {
      if (
        !aiVoiceVisualizer.isRecordingInProgress &&
        !aiVoiceVisualizer.isProcessingStartRecording
      ) {
        aiVoiceVisualizer.startRecording();
      }
      return;
    }

    if (aiVoiceVisualizer.isRecordingInProgress) {
      aiVoiceVisualizer.stopRecording();
    }
    if (!aiVoiceVisualizer.isCleared) {
      aiVoiceVisualizer.clearCanvas();
    }
  }, [aiRecording, aiVoiceVisualizer, prescribeMode]);

  useEffect(() => {
    if (prescribeMode !== "ai") {
      return;
    }

    aiTranscriptRef.current?.scrollTo({
      top: aiTranscriptRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [aiDisplayEntries.length, aiRecording, prescribeMode]);

  // ── Navigation ──
  const resetAiState = useCallback(() => {
    void resetAiSession();
    setAiReportGenerating(false);
    setAiReportReady(false);
    setAiReportProgress(0);
    setAiReportStep("");
    setRestoredAiReportData(null);
    setAiReportSections({
      allergies: true, symptoms: true, vitals: true, medications: true,
      diet: true, exercise: true, followUp: true, precautions: true,
    });
  }, [resetAiSession]);

  const lastSelectedConsultationIdRef = useRef<string | null>(null);
  useEffect(() => {
    const currentConsultationId = selectedSessionPatient?.consultationId ?? null;
    if (lastSelectedConsultationIdRef.current === currentConsultationId) {
      return;
    }

    lastSelectedConsultationIdRef.current = currentConsultationId;
    setItems([]);
    setAdditionalNotes("");
    setDiagnosis(selectedSessionPatient?.diagnosis?.join(", ") || "");
    setSavedSuccess(false);
    setManualAdvisory(createEmptyManualAdvisory());
    setAdvisoryOpen(false);
    setShowCompiledAdvisoryView(false);
    setPrescribeMode("smart");
    setSmartInput("");
    setSmartChipIdx(0);
    setResolvedMed(null);
    setEditingItemId(null);
    resetAiState();
    setDismissedAlerts(new Set());
    setAlertsExpanded(true);

    if (currentConsultationId) {
      setTimeout(() => smartInputRef.current?.focus(), 100);
    }
  }, [
    resetAiState,
    selectedSessionPatient?.consultationId,
    selectedSessionPatient?.diagnosis,
  ]);

  const applyPrescriptionDetail = useCallback((detail: AppointmentPrescriptionDetail) => {
    setSavedPrescriptionStatus(detail.context.prescriptionStatus);
    setItems(
      (detail.items ?? []).map((item) => ({
        id: item.id,
        medication: item.medication,
        type: item.type || "Tablet",
        dosage: item.dosage || "",
        frequency: item.frequency || "",
        route: item.route || "Oral",
        duration: item.duration || "",
        instructions: item.instructions || "",
        quantity: item.quantity || "",
        refills: item.refills || "0",
        rawText: item.rawText || undefined,
      })),
    );
    setAdditionalNotes(detail.additionalNotes || "");
    setDiagnosis((detail.diagnosis ?? []).join(", "));
    setManualAdvisory({
      dietInclude: detail.dietInclude ?? [],
      dietAvoid: detail.dietAvoid ?? [],
      dietNotes: detail.dietNotes || "",
      exercises: (detail.exercises ?? []).map((exercise) => ({
        activity: exercise.activity,
        detail: exercise.detail || "",
      })),
      followUpDate: detail.followUpDate || "",
      followUpTests: detail.followUpTests ?? [],
      followUpMonitoring: detail.followUpMonitoring ?? [],
      precautions: detail.precautions ?? [],
      redFlags: detail.redFlags ?? [],
    });

    const aiState = detail.aiState as AppointmentPrescriptionAiState | null | undefined;
    if (detail.context.entryMode === "ai" && aiState) {
      setPrescribeMode("ai");
      hydrateAiSession({
        transcriptLines: aiState.transcript ?? [],
        suggestions: aiState.suggestions ?? [],
        recording: aiState.recording ?? null,
      });
      setAiReportReady(Boolean(aiState.reportReady));
      setAiReportProgress(aiState.reportProgress ?? 0);
      setAiReportStep(aiState.reportStep || "");
      setAiReportSections(
        aiState.aiReportSections ?? {
          allergies: true, symptoms: true, vitals: true, medications: true,
          diet: true, exercise: true, followUp: true, precautions: true,
        },
      );
      setRestoredAiReportData(
        normalizeAiReportData(aiState.reportPayload),
      );
      return;
    }

    resetAiState();
  }, [hydrateAiSession, resetAiState]);

  useEffect(() => {
    let active = true;

    async function loadSelectedPrescription() {
      if (!selectedSessionPatient?.consultationId) {
        return;
      }

      try {
        setDetailLoading(true);
        const detail = await appointmentsService.getAppointmentPrescription(
          selectedSessionPatient.consultationId,
        );
        if (!active) return;
        applyPrescriptionDetail(detail);
      } catch {
        if (!active) return;
        setSavedPrescriptionStatus(null);
        setItems([]);
        setAdditionalNotes("");
        setDiagnosis(selectedSessionPatient.diagnosis?.join(", ") || "");
        resetAiState();
      } finally {
        if (active) {
          setDetailLoading(false);
        }
      }
    }

    void loadSelectedPrescription();
    return () => {
      active = false;
    };
  }, [applyPrescriptionDetail, resetAiState, selectedSessionPatient?.consultationId]);

  useEffect(() => {
    let active = true;

    async function loadPatientHistory() {
      if (prescribeMode !== "history" || !selectedSessionPatient?.patientId) {
        return;
      }

      try {
        setHistoryLoading(true);
        const response = await appointmentsService.getAppointments(
          {
            patientId: selectedSessionPatient.patientId,
          },
          { page: 1, pageSize: 20 },
          { field: "appointmentDate", direction: "DESC" },
        );
        if (!active) return;
        setHistoryRows(response.data ?? []);
      } catch {
        if (!active) return;
        setHistoryRows([]);
        toast.error("Failed to load patient history");
      } finally {
        if (active) {
          setHistoryLoading(false);
        }
      }
    }

    void loadPatientHistory();
    return () => {
      active = false;
    };
  }, [prescribeMode, selectedSessionPatient?.patientId]);

  const currentIdx = selectedSessionPatient ? sessionPatients.findIndex((p) => p.consultationId === selectedSessionPatient.consultationId) : -1;
  const selectSessionPatient = useCallback((sp: SessionPatient) => {
    if (selectedSessionPatient?.consultationId === sp.consultationId) {
      return;
    }
    navigateTo(`/opd/prescriptions/${sp.consultationId}`);
  }, [navigateTo, selectedSessionPatient?.consultationId]);

  const goBack = () => {
    navigateTo("/opd/prescriptions");
  };

  const goToNextPatient = () => {
    if (currentIdx >= 0 && currentIdx < sessionPatients.length - 1) {
      selectSessionPatient(sessionPatients[currentIdx + 1]);
    }
  };

  // ── Smart inline autocomplete — context-aware single input ──
  type SmartContext = "medication" | "strength" | "frequency" | "duration" | "instructions" | "freetext";

  // Ghost text: inline autocomplete suggestion
  // Detect context from the single input text
  const detectContext = (text: string): { context: SmartContext; currentToken: string; beforeToken: string; med: PharmacyLookupMedication | null } => {
    const trimmed = text.trimEnd();
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return { context: "medication", currentToken: "", beforeToken: "", med: null };
    let searchStart = 0;
    const firstLower = tokens[0]?.toLowerCase() || "";
    if (typeShortMap[firstLower]) searchStart = 1;
    let foundMed: PharmacyLookupMedication | null = null;
    let medTokenCount = 0;
    const searchTokens = tokens.slice(searchStart);
    for (let len = Math.min(searchTokens.length, 4); len >= 1; len--) {
      const candidate = searchTokens.slice(0, len).join(" ");
      const match = medicationDB.find((m) => m.name.toLowerCase() === candidate.toLowerCase());
      if (match) { foundMed = match; medTokenCount = len; break; }
    }
    if (!foundMed) {
      const typeLen = searchStart > 0 ? tokens[0].length + 1 : 0;
      return { context: "medication", currentToken: text.slice(typeLen).trimStart(), beforeToken: text.slice(0, typeLen), med: null };
    }
    const afterMedTokens = tokens.slice(searchStart + medTokenCount);
    const endsWithSpace = text.endsWith(" ");
    const lastToken = endsWithSpace ? "" : (afterMedTokens[afterMedTokens.length - 1] || "");
    const beforeLast = endsWithSpace ? text : text.slice(0, text.length - lastToken.length);
    const afterText = afterMedTokens.join(" ");
    const hasStrength = /\d+\.?\d*\s*(mg|mcg|ml|units|u|%|g|IU)/i.test(afterText);
    const hasFreq = /\b(\d-\d-\d(-\d)?|OD|BD|TDS|QDS|Q\d+H|SOS|HS|AC|PC|STAT|PRN)\b/i.test(afterText);
    const hasDuration = /\b\d+\s*(days?|weeks?|months?)\b/i.test(afterText);
    const hasInstrDash = /\s-\s/.test(afterText);
    if (hasInstrDash) {
      const dashIdx = text.lastIndexOf(" - ");
      return { context: "instructions", currentToken: text.slice(dashIdx + 3), beforeToken: text.slice(0, dashIdx + 3), med: foundMed };
    }
    if (!hasStrength) return { context: "strength", currentToken: lastToken, beforeToken: beforeLast, med: foundMed };
    if (!hasFreq) return { context: "frequency", currentToken: lastToken, beforeToken: beforeLast, med: foundMed };
    if (!hasDuration) return { context: "duration", currentToken: lastToken, beforeToken: beforeLast, med: foundMed };
    return { context: "instructions", currentToken: lastToken, beforeToken: beforeLast, med: foundMed };
  };

  const resolveMedication = useCallback((value: string) => {
    // Order- and form-word-insensitive: "Sotret Capsule 20mg" is the master's
    // "Sotret 20mg Capsule". See pharmacy-medicine-match.helpers.ts.
    return findPharmacyMedicine(value, medicationDB);
  }, [medicationDB]);

  const smartCtx = useMemo(() => detectContext(smartInput), [smartInput, medicationDB]);

  useEffect(() => {
    if (smartCtx.med && smartCtx.med.name !== resolvedMed?.name) setResolvedMed(smartCtx.med);
    if (!smartCtx.med && smartCtx.context === "medication" && !smartInput.trim()) setResolvedMed(null);
  }, [smartCtx.med?.name, smartCtx.context, smartInput]);

  const smartChips = useMemo((): string[] => {
    const { context, currentToken, med } = smartCtx;
    const q = currentToken.toLowerCase().trim();
    if (context === "medication") {
      if (!q) return [];
      return medicationDB.filter((m) => m.name.toLowerCase().startsWith(q) || m.name.toLowerCase().includes(q)).slice(0, 8).map((m) => m.name);
    }
    if (context === "strength") {
      const strengths = med?.strengths || [];
      if (!q) return strengths;
      return strengths.filter((s) => s.toLowerCase().startsWith(q) || s.toLowerCase().includes(q));
    }
    if (context === "frequency") {
      const allFreqs = Object.keys(freqMap);
      if (!q) return allFreqs.slice(0, 8);
      return allFreqs.filter((f) => f.toLowerCase().startsWith(q) || freqMap[f].toLowerCase().includes(q)).slice(0, 8);
    }
    if (context === "duration") {
      const durs = ["3 days", "5 days", "7 days", "10 days", "14 days", "21 days", "30 days"];
      if (!q) return durs;
      return durs.filter((d) => d.includes(q));
    }
    if (context === "instructions") {
      const instrs = [
        "After meals", "Before meals", "With meals",
        "After breakfast", "After lunch", "After dinner",
        "Before breakfast", "Before lunch", "Before dinner",
        "Empty stomach", "On empty stomach in the morning",
        "At bedtime", "At night before sleep",
        "With water", "With lukewarm water", "With warm water",
        "With milk", "With warm milk", "With honey",
        "With food", "With light food",
        "SOS only", "When needed", "As required",
        "Do not crush", "Do not chew", "Swallow whole",
        "Chew before swallowing", "Dissolve in water",
        "Keep under tongue", "Sublingual use only",
        "Apply on affected area", "Apply thin layer", "For external use only",
        "Shake well before use", "Use with spacer",
        "Avoid sun exposure", "Avoid dairy products", "Avoid alcohol",
        "Take with antacid", "Take 30 min before meals",
        "Do not skip doses", "Complete full course",
      ];
      if (!q) return instrs.slice(0, 10);
      return instrs.filter((i) => i.toLowerCase().includes(q)).slice(0, 10);
    }
    return [];
  }, [smartCtx]);

  const ghostText = useMemo((): string => {
    const { currentToken } = smartCtx;
    if (!currentToken.trim() || smartChips.length === 0) return "";
    const sel = smartChips[smartChipIdx] || smartChips[0];
    if (!sel) return "";
    if (sel.toLowerCase().startsWith(currentToken.toLowerCase())) return sel.slice(currentToken.length);
    return "";
  }, [smartCtx, smartChips, smartChipIdx]);

  const contextLabel = useMemo((): string => {
    const map: Record<SmartContext, string> = {
      medication: "Medications", strength: "Strengths", frequency: "Frequency",
      duration: "Duration", instructions: "Instructions", freetext: "",
    };
    return map[smartCtx.context] || "";
  }, [smartCtx.context]);

  // Accept a suggestion chip: replace current token and continue typing
  const acceptChip = (chip: string) => {
    const { beforeToken, context } = smartCtx;
    let newVal = beforeToken;
    // Ensure space before appending chip
    if (newVal.length > 0 && !newVal.endsWith(" ")) {
      newVal += " ";
    }
    if (context === "duration" && !newVal.trimEnd().endsWith("x")) {
      newVal = newVal.trimEnd() + " x ";
    }
    if (context === "instructions" && !newVal.includes(" - ")) {
      newVal = newVal.trimEnd() + " - ";
    }
    newVal += chip + " ";
    setSmartInput(newVal);
    setSmartChipIdx(0);
    smartInputRef.current?.focus();
  };

  const handleSmartInputChange = (value: string) => {
    setSmartInput(value);
    setSmartChipIdx(0);
  };

  const addSmartItem = () => {
    const text = smartInput.trim();
    if (!text) return;
    const parsed = parseSmart(text);
    if (editingItemId) {
      setItems((prev) => prev.map((item) => item.id === editingItemId ? { ...parsed, id: item.id } : item));
      setEditingItemId(null);
    } else {
      setItems((prev) => [...prev, parsed]);
    }
    toast.success(`${parsed.medication} ${parsed.dosage} added`);
    // Check for immediate safety alerts with the new item
    const newMedNames = editingItemId
      ? items.map((it) => it.id === editingItemId ? parsed.medication : it.medication)
      : [...items.map((it) => it.medication), parsed.medication];
    const newAlerts: string[] = [];
    for (const interaction of drugInteractions) {
      const [drugA, drugB] = interaction.drugs;
      const hasA = newMedNames.some((m) => m.toLowerCase() === drugA.toLowerCase());
      const hasB = newMedNames.some((m) => m.toLowerCase() === drugB.toLowerCase());
      if (hasA && hasB && (parsed.medication.toLowerCase() === drugA.toLowerCase() || parsed.medication.toLowerCase() === drugB.toLowerCase())) {
        if (interaction.severity === "critical") newAlerts.push(`CRITICAL: ${interaction.effect}`);
        else if (interaction.severity === "warning") newAlerts.push(`Warning: ${interaction.effect}`);
      }
    }
    if (selectedPatient) {
      const patientAllergies = selectedPatient.allergies.map((a) => a.toLowerCase());
      for (const ref of allergyCrossRef) {
        const hasAllergy = ref.allergyKeywords.some((kw) => patientAllergies.some((pa) => pa.includes(kw) || kw.includes(pa)));
        if (hasAllergy && ref.medications.some((m) => m.toLowerCase() === parsed.medication.toLowerCase())) {
          newAlerts.push(`ALLERGY: ${ref.crossAllergyNote}`);
        }
      }
    }
    if (newAlerts.length > 0) {
      setTimeout(() => toast.warning(`Safety Alert for ${parsed.medication}: ${newAlerts[0]}`, { duration: 6000 }), 300);
    }
    setSmartInput(""); setSmartChipIdx(0); setResolvedMed(null);
    setTimeout(() => smartInputRef.current?.focus(), 50);
  };

  const handleSmartKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Tab" && smartChips.length > 0) {
      e.preventDefault();
      acceptChip(smartChips[smartChipIdx] || smartChips[0]);
      return;
    }
    if (e.key === "ArrowDown") {
      if (smartChips.length > 1) { e.preventDefault(); setSmartChipIdx((prev) => Math.min(prev + 1, smartChips.length - 1)); }
      return;
    }
    if (e.key === "ArrowUp") {
      if (smartChips.length > 1) { e.preventDefault(); setSmartChipIdx((prev) => Math.max(prev - 1, 0)); }
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (smartChips.length > 0 && smartCtx.currentToken.trim()) {
        acceptChip(smartChips[smartChipIdx] || smartChips[0]);
      } else if (smartInput.trim()) {
        addSmartItem();
      }
      return;
    }
    if (e.key === "Escape") {
      setSmartInput(""); setSmartChipIdx(0); setResolvedMed(null); setEditingItemId(null);
    }
  };

  // Parser for both smart input and templates
  const parseSmart = (text: string): PrescriptionItem => {
    const words = text.trim().split(/\s+/);
    let type = "Tablet", medication = "", dosage = "", frequency = "", duration = "", instructions = "", route = "Oral";
    let startIdx = 0;
    const firstLower = words[0]?.toLowerCase() || "";
    if (typeShortMap[firstLower]) { type = typeShortMap[firstLower]; startIdx = 1; }
    const dosagePattern = /\d+\.?\d*\s*(mg|mcg|ml|units|u|%|g|IU)/i;
    const freqPattern = /\b(\d-\d-\d(-\d)?|OD|BD|TDS|QDS|Q\d+H|SOS|HS|AC|PC|STAT|PRN)\b/i;
    const durationPattern = /\bx\s*(\d+\s*(days?|weeks?|months?|d|w|m)|ongoing|prn|sos)/i;
    // Require spaces around dash to avoid matching frequency dashes like "1-0-1"
    const instructionPattern = /\s+[-–—]\s+(.+)$/;
    const fullText = words.slice(startIdx).join(" ");
    const instrMatch = fullText.match(instructionPattern);
    if (instrMatch) instructions = instrMatch[1].trim();
    const textWithoutInstr = instrMatch ? fullText.slice(0, instrMatch.index!) : fullText;
    const durMatch = textWithoutInstr.match(durationPattern);
    if (durMatch) duration = durMatch[1].trim();
    const freqMatch = textWithoutInstr.match(freqPattern);
    if (freqMatch) { const f = freqMatch[1].toUpperCase().replace(/\s/g, ""); frequency = freqMap[f] || freqMatch[1]; }
    const doseMatch = textWithoutInstr.match(dosagePattern);
    if (doseMatch) dosage = doseMatch[0].trim();
    let medText = textWithoutInstr.replace(dosagePattern, "").replace(freqPattern, "").replace(durationPattern, "").replace(/\bx\b/i, "").replace(/\s+/g, " ").trim();
    medication = medText;
    const medInfo = medicationDB.find((m) => m.name.toLowerCase() === medication.toLowerCase());
    if (medInfo) { medication = medInfo.name; type = medInfo.type; route = medInfo.route; if (!dosage) dosage = medInfo.strengths[0] || ""; if (!frequency) frequency = freqMap[medInfo.defaultFreq] || medInfo.defaultFreq; }
    if (type === "Injection") route = "IV";
    else if (type === "Inhaler") route = "Inhalation";
    else if (type === "Cream" || type === "Ointment") route = "Topical";
    else if (type === "Drops") route = "Ophthalmic";
    return { id: `rx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, medication, type, dosage, frequency, route, duration, instructions, quantity: "", refills: "0" };
  };

  const removeItem = (rxId: string) => setItems((p) => p.filter((r) => r.id !== rxId));
  const duplicateItem = (rxId: string) => {
    const src = items.find((r) => r.id === rxId);
    if (src) setItems((p) => [...p, { ...src, id: `rx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` }]);
  };
  const editSmartItem = (rxId: string) => {
    const item = items.find((r) => r.id === rxId);
    if (!item) return;
    setEditingItemId(rxId);
    setPrescribeMode("smart");
    const typeShort = Object.entries(typeShortMap).find(([_, v]) => v === item.type)?.[0] || "";
    const prefix = typeShort ? (typeShort.charAt(0).toUpperCase() + typeShort.slice(1)) : "";
    const freqCode = Object.entries(freqMap).find(([_, v]) => v === item.frequency)?.[0] || item.frequency;
    const parts = [prefix, item.medication, item.dosage, freqCode, item.duration ? `x ${item.duration}` : "", item.instructions ? `- ${item.instructions}` : ""].filter(Boolean);
    setSmartInput(parts.join(" "));
    setSmartChipIdx(0);
    setTimeout(() => smartInputRef.current?.focus(), 50);
  };

  const startInlineEdit = (rxId: string) => {
    const item = items.find((r) => r.id === rxId);
    if (!item) return;
    setInlineEditId(rxId);
    setInlineEditData({ ...item });
    setInlineMedSearch(item.medication);
    // Pre-populate smart bar with existing prescription text
    const typeShort = Object.entries(typeShortMap).find(([_, v]) => v === item.type)?.[0] || "";
    const prefix = typeShort ? (typeShort.charAt(0).toUpperCase() + typeShort.slice(1)) : "";
    const freqCode = Object.entries(freqMap).find(([_, v]) => v === item.frequency)?.[0] || item.frequency;
    const smartParts = [prefix, item.medication, item.dosage, freqCode, item.duration ? `x ${item.duration}` : "", item.instructions ? `- ${item.instructions}` : ""].filter(Boolean);
    setInlineSmartText(smartParts.join(" "));
    setInlineSmartChipIdx(0);
    setInlineMedFocused(false);
    setInlineDosageFocused(false);
    setInlineFreqFocused(false);
    setTimeout(() => inlineSmartRef.current?.focus(), 80);
  };
  const saveInlineEdit = () => {
    if (!inlineEditId) return;
    setItems((prev) => prev.map((item) => item.id === inlineEditId ? { ...item, ...inlineEditData } : item));
    setInlineEditId(null);
    setInlineEditData({});
    setInlineSmartText("");
    setInlineSmartChipIdx(0);
    toast.success("Medication updated");
  };
  const cancelInlineEdit = () => {
    setInlineEditId(null);
    setInlineEditData({});
    setInlineSmartText("");
    setInlineSmartChipIdx(0);
  };
  const applyInlineSmart = () => {
    const text = inlineSmartText.trim();
    if (!text) return;
    const parsed = parseSmart(text);
    setInlineEditData((p) => ({
      ...p,
      medication: parsed.medication,
      type: parsed.type,
      dosage: parsed.dosage,
      frequency: parsed.frequency,
      route: parsed.route,
      duration: parsed.duration,
      instructions: parsed.instructions,
      quantity: parsed.quantity,
    }));
    setInlineMedSearch(parsed.medication);
    setInlineSmartText("");
    setInlineSmartChipIdx(0);
    toast.success("Fields updated from smart input");
  };
  const inlineMedSuggestions = useMemo(() => {
    const q = inlineMedSearch.toLowerCase().trim();
    if (!q) return medicationDB.slice(0, 8);
    const exact = medicationDB.find((m) => m.name.toLowerCase() === q);
    if (exact) return [];
    return medicationDB.filter((m) => m.name.toLowerCase().startsWith(q) || m.name.toLowerCase().includes(q)).slice(0, 8);
  }, [inlineMedSearch]);
  const inlineResolvedMed = useMemo(() => {
    return medicationDB.find((m) => m.name.toLowerCase() === (inlineEditData.medication || "").toLowerCase()) || null;
  }, [inlineEditData.medication]);
  const inlineFreqSuggestions = useMemo(() => {
    const q = (inlineEditData.frequency || "").toLowerCase().trim();
    const allFreqs = Object.entries(freqMap).map(([code, label]) => ({ code, label }));
    if (!q) return allFreqs.slice(0, 8);
    return allFreqs.filter((f) => f.label.toLowerCase().includes(q) || f.code.toLowerCase().includes(q)).slice(0, 8);
  }, [inlineEditData.frequency]);

  // ── Inline Smart Input — full context-aware autocomplete (same as main smart bar) ──
  const inlineSmartCtx = useMemo(() => detectContext(inlineSmartText), [inlineSmartText]);

  const inlineSmartChips = useMemo((): string[] => {
    const { context, currentToken, med } = inlineSmartCtx;
    const q = currentToken.toLowerCase().trim();
    if (context === "medication") {
      if (!q) return [];
      return medicationDB.filter((m) => m.name.toLowerCase().startsWith(q) || m.name.toLowerCase().includes(q)).slice(0, 8).map((m) => m.name);
    }
    if (context === "strength") {
      const strengths = med?.strengths || [];
      if (!q) return strengths;
      return strengths.filter((s) => s.toLowerCase().startsWith(q) || s.toLowerCase().includes(q));
    }
    if (context === "frequency") {
      const allFreqs = Object.keys(freqMap);
      if (!q) return allFreqs.slice(0, 8);
      return allFreqs.filter((f) => f.toLowerCase().startsWith(q) || freqMap[f].toLowerCase().includes(q)).slice(0, 8);
    }
    if (context === "duration") {
      const durs = ["3 days", "5 days", "7 days", "10 days", "14 days", "21 days", "30 days"];
      if (!q) return durs;
      return durs.filter((d) => d.includes(q));
    }
    if (context === "instructions") {
      const instrs = [
        "After meals", "Before meals", "With meals", "Empty stomach",
        "At bedtime", "With water", "With lukewarm water",
        "SOS only", "Do not crush", "Swallow whole",
        "Apply on affected area", "Shake well before use",
        "Avoid alcohol", "Complete full course",
      ];
      if (!q) return instrs.slice(0, 10);
      return instrs.filter((i) => i.toLowerCase().includes(q)).slice(0, 10);
    }
    return [];
  }, [inlineSmartCtx]);

  const inlineGhostText = useMemo((): string => {
    const { currentToken } = inlineSmartCtx;
    if (!currentToken.trim() || inlineSmartChips.length === 0) return "";
    const sel = inlineSmartChips[inlineSmartChipIdx] || inlineSmartChips[0];
    if (!sel) return "";
    if (sel.toLowerCase().startsWith(currentToken.toLowerCase())) return sel.slice(currentToken.length);
    return "";
  }, [inlineSmartCtx, inlineSmartChips, inlineSmartChipIdx]);

  const inlineContextLabel = useMemo((): string => {
    const map: Record<string, string> = {
      medication: "Medications", strength: "Strengths", frequency: "Frequency",
      duration: "Duration", instructions: "Instructions", freetext: "",
    };
    return map[inlineSmartCtx.context] || "";
  }, [inlineSmartCtx.context]);

  const inlineAcceptChip = (chip: string) => {
    const { beforeToken, context } = inlineSmartCtx;
    let newVal = beforeToken;
    // Ensure space before appending chip
    if (newVal.length > 0 && !newVal.endsWith(" ")) {
      newVal += " ";
    }
    if (context === "duration" && !newVal.trimEnd().endsWith("x")) {
      newVal = newVal.trimEnd() + " x ";
    }
    if (context === "instructions" && !newVal.includes(" - ")) {
      newVal = newVal.trimEnd() + " - ";
    }
    newVal += chip + " ";
    setInlineSmartText(newVal);
    setInlineSmartChipIdx(0);
    inlineSmartRef.current?.focus();
  };

  const inlineHandleSmartKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Tab" && inlineSmartChips.length > 0) {
      e.preventDefault();
      inlineAcceptChip(inlineSmartChips[inlineSmartChipIdx] || inlineSmartChips[0]);
      return;
    }
    if (e.key === "ArrowDown") {
      if (inlineSmartChips.length > 1) { e.preventDefault(); setInlineSmartChipIdx((prev) => Math.min(prev + 1, inlineSmartChips.length - 1)); }
      return;
    }
    if (e.key === "ArrowUp") {
      if (inlineSmartChips.length > 1) { e.preventDefault(); setInlineSmartChipIdx((prev) => Math.max(prev - 1, 0)); }
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      // If there's a partial token being typed and chips are showing, accept the top chip first
      if (inlineSmartChips.length > 0 && inlineSmartCtx.currentToken.trim()) {
        inlineAcceptChip(inlineSmartChips[inlineSmartChipIdx] || inlineSmartChips[0]);
      } else if (inlineSmartText.trim()) {
        applyInlineSmart();
      }
      return;
    }
    if (e.key === "Escape") {
      setInlineSmartText(""); setInlineSmartChipIdx(0);
    }
  };

  const applyTemplate = (template: typeof prescriptionTemplates[0]) => {
    const parsed = template.items.map((text) => parseSmart(text));
    setItems((prev) => [...prev, ...parsed]);
    toast.success(`Template "${template.name}" applied — ${template.items.length} medications added`);
  };

  // ── Manual add ──
  const addManualItem = () => {
    if (!manMedication.trim()) { toast.error("Enter medication name"); return; }
    const item: PrescriptionItem = {
      id: `rx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      medication: manMedication, type: manType, dosage: manDosage,
      frequency: freqMap[manFrequency] || manFrequency, route: manRoute,
      duration: manDuration, instructions: manInstructions, quantity: "", refills: "0",
    };
    setItems((prev) => [...prev, item]);
    setManMedication(""); setManDosage(""); setManDuration(""); setManInstructions("");
    toast.success(`${item.medication} added`);
  };

  // ── AI recording simulation ──
  const startAiRecording = async (
    mode: "prescription" | "audio_test" = "prescription",
  ) => {
    setRestoredAiReportData(null);
    setAiReportReady(false);
    setAiReportGenerating(false);
    setAiReportProgress(0);
    setAiReportStep("");

    try {
      await aiSession.start(mode);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : mode === "audio_test"
            ? "Unable to start audio quality test"
            : "Unable to start AI transcription",
      );
    }
  };

  const stopAiRecording = async () => {
    try {
      const processed = await aiSession.stop();
      if (!processed) {
        return;
      }

      setAiReportGenerating(false);
      setAiReportReady(Boolean(processed.reportReady));
      setAiReportProgress(processed.reportProgress ?? 100);
      setAiReportStep(processed.reportStep ?? "Completed");
      setAiReportSections(
        processed.aiReportSections ?? {
          allergies: true, symptoms: true, vitals: true, medications: true,
          diet: true, exercise: true, followUp: true, precautions: true,
        },
      );
      setRestoredAiReportData(
        normalizeAiReportData(processed.reportPayload),
      );
      toast.success("AI consultation capture processed");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to stop AI transcription",
      );
    }
  };

  const retryAiProcessing = async () => {
    try {
      const processed = await aiSession.retryProcessing();
      if (!processed) {
        return;
      }

      setAiReportGenerating(false);
      setAiReportReady(Boolean(processed.reportReady));
      setAiReportProgress(processed.reportProgress ?? 100);
      setAiReportStep(processed.reportStep ?? "Completed");
      setAiReportSections(
        processed.aiReportSections ?? {
          allergies: true, symptoms: true, vitals: true, medications: true,
          diet: true, exercise: true, followUp: true, precautions: true,
        },
      );
      setRestoredAiReportData(
        (processed.reportPayload as AiReportData | null) ?? null,
      );
      toast.success("AI consultation capture processed");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to retry AI transcription",
      );
    }
  };

  const acceptAiSuggestion = (rx: (typeof aiSuggestions)[number]) => {
    setItems((prev) => [...prev, {
      id: `rx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      medication: rx.medication,
      type: rx.type || "Tablet",
      dosage: rx.dosage || "",
      frequency: rx.frequency || "",
      route: rx.route || "Oral",
      duration: rx.duration || "",
      instructions: rx.instructions || "",
      quantity: rx.quantity || "",
      refills: rx.refills || "0",
      rawText: rx.rawText || undefined,
    }]);
    aiSession.removeSuggestion(rx.id);
    toast.success(`${rx.medication} added to prescription`);
  };

  const acceptAllAiSuggestions = () => {
    const newItems = aiSuggestions.map((rx) => ({
      id: `rx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      medication: rx.medication,
      type: rx.type || "Tablet",
      dosage: rx.dosage || "",
      frequency: rx.frequency || "",
      route: rx.route || "Oral",
      duration: rx.duration || "",
      instructions: rx.instructions || "",
      quantity: rx.quantity || "",
      refills: rx.refills || "0",
      rawText: rx.rawText || undefined,
    }));
    setItems((prev) => [...prev, ...newItems]);
    aiSession.clearSuggestions();
    toast.success(`${newItems.length} medications added from AI suggestions`);
  };

  const handleSave = async () => {
    if (!selectedSessionPatient) { toast.error("Select a patient first"); return; }
    if (items.length === 0) { toast.error("Add at least one medication"); return; }
    const unresolvedMedicines = items.filter((item) => item.medication.trim() && !resolveMedication(item.medication));
    if (unresolvedMedicines.length > 0) {
      toast.error(describeUnmatchedMedicines(unresolvedMedicines.map((item) => item.medication)));
      return;
    }
    const unresolvedCritical = activeAlerts.filter((a) => a.severity === "critical");
    if (unresolvedCritical.length > 0) {
      toast.warning(`${unresolvedCritical.length} critical safety alert(s) unresolved. Review before saving.`, { duration: 5000 });
    }
    try {
      const entryMode = prescribeMode === "ai" ? "ai" : prescribeMode === "manual" ? "manual" : "smart";
      const advisoryPayload =
        prescribeMode === "ai" && displayAiReportData
          ? mapAiReportToManualAdvisory(displayAiReportData)
          : manualAdvisory;
      const detail = await appointmentsService.upsertAppointmentPrescription(
        selectedSessionPatient.consultationId,
        {
          status: "prescribed",
          entryMode,
          diagnosis: diagnosis.split(/,|\n/).map((value) => value.trim()).filter(Boolean),
          additionalNotes,
          items: items.map((item) => ({
            medication: item.medication,
            medicineId: resolvePrescriptionMedicineId(item, medicationDB),
            type: item.type,
            dosage: item.dosage,
            frequency: item.frequency,
            route: item.route,
            duration: item.duration,
            instructions: item.instructions,
            quantity: item.quantity,
            refills: item.refills,
            rawText: item.rawText,
          })),
          dietInclude: advisoryPayload.dietInclude,
          dietAvoid: advisoryPayload.dietAvoid,
          dietNotes: advisoryPayload.dietNotes,
          exercises: advisoryPayload.exercises,
          followUpDate: advisoryPayload.followUpDate || undefined,
          followUpTests: advisoryPayload.followUpTests,
          followUpMonitoring: advisoryPayload.followUpMonitoring,
          precautions: advisoryPayload.precautions,
          redFlags: advisoryPayload.redFlags,
          aiState: prescribeMode === "ai" ? {
            transcript: aiTranscript,
            suggestions: aiSuggestions.map((item) => ({
              medication: item.medication,
              type: item.type,
              dosage: item.dosage,
              frequency: item.frequency,
              route: item.route,
              duration: item.duration,
              instructions: item.instructions,
              quantity: item.quantity,
              refills: item.refills,
              rawText: item.rawText ?? null,
            })),
            reportReady: aiReportReady,
            reportProgress: aiReportProgress,
            reportStep: aiReportStep,
            aiReportSections,
            reportPayload: displayAiReportData
              ? (displayAiReportData as unknown as Record<string, unknown>)
              : null,
            recording: aiSession.recording ?? null,
          } : undefined,
        },
      );
      applyPrescriptionDetail(detail);
      setBoardData((prev) => prev ? ({
        ...prev,
        items: prev.items.map((item) => item.appointmentId === selectedSessionPatient.consultationId
          ? {
              ...item,
              diagnosis: detail.diagnosis,
              prescriptions: detail.items.length,
              prescriptionStatus: detail.context.prescriptionStatus,
              prescribedAt: detail.context.prescribedAt,
              entryMode: detail.context.entryMode,
            }
          : item),
      }) : prev);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save prescription");
      return;
    }
    setFulfilmentRefreshKey((key) => key + 1);
    setSavedSuccess(true);
    // replaced by persisted board refresh
    const savedMsg = unresolvedCritical.length > 0
      ? `Prescription saved with ${unresolvedCritical.length} unresolved alert(s) for ${selectedSessionPatient.patientName}`
      : `Prescription saved for ${selectedSessionPatient.patientName} — ${items.length} medication(s)`;
    toast.success(savedMsg);
    setTimeout(() => setSavedSuccess(false), 4000);
  };

  const handlePrint = () => {
    if (!selectedSessionPatient?.consultationId) {
      toast.error("Select a prescription session to print");
      return;
    }

    openInlinePdf(
      appointmentsService.getAppointmentPrescriptionPdfUrl(
        selectedSessionPatient.consultationId,
      ),
    );
  };

  const handleSendToPatient = async () => {
    if (!selectedSessionPatient?.consultationId) {
      toast.error("Select a prescription session to send");
      return;
    }

    try {
      await appointmentsService.sendAppointmentPrescription(
        selectedSessionPatient.consultationId,
      );
      toast.success("Sent to patient");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to send prescription to patient",
      );
    }
  };

  const continueAiRecording = async () => {
    try {
      await aiSession.continueRecording();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to continue AI transcription",
      );
    }
  };

  const clearAndStartNewAiRecording = async () => {
    setRestoredAiReportData(null);
    setAiReportReady(false);
    setAiReportGenerating(false);
    setAiReportProgress(0);
    setAiReportStep("");

    try {
      await aiSession.reset();
      await aiSession.start("prescription");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to clear and start a new AI recording",
      );
    }
  };

  const initials = selectedSessionPatient ? selectedSessionPatient.patientName.split(" ").map((n) => n[0]).join("").slice(0, 2) : "";
  const formatTime = (s: number) => `${Math.floor(s / 60).toString().padStart(2, "0")}:${(s % 60).toString().padStart(2, "0")}`;
  const formatHistoryDate = (value: string) =>
    new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  const toHistoryStatus = (status: AppointmentConsultationListItem["status"]) => {
    switch (status) {
      case "scheduled":
        return "Waiting";
      case "checked_in":
        return "Checked-In";
      case "in_consultation":
        return "In-Progress";
      case "completed":
        return "Completed";
      case "cancelled":
        return "Cancelled";
      case "no_show":
        return "No-Show";
      default:
        return "Waiting";
    }
  };

  // ─────────────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────────────

  // ═══ VIEW 1: SESSION LIST ═══
  if (
    !selectedSessionPatient &&
    selectedConsultationIdFromRoute &&
    (boardLoading || directRouteLoading || shouldResolveDirectRoutePatient)
  ) {
    return (
      <>
        <PageHeader
          title="Quick Prescribe"
          breadcrumbs={[
            { label: "Session", onClick: () => navigateTo("/opd/prescriptions") },
            { label: "Loading..." },
          ]}
          layout="breadcrumb-left"
          isPinned={isHeaderPinned}
          onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        />
        <div className={`px-4 pb-6 ${isHeaderPinned ? "pt-4" : ""}`}>
          <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 p-3 mb-4">
            <div className="flex items-center gap-3">
              <Skeleton className="h-8 w-16 rounded-md" />
              <Skeleton className="h-9 w-9 rounded-full" />
              <div className="flex-1 min-w-0 space-y-2">
                <Skeleton className="h-3.5 w-48" />
                <Skeleton className="h-2.5 w-72" />
              </div>
              <Skeleton className="h-7 w-14 rounded-md" />
              <Skeleton className="h-8 w-24 rounded-md" />
            </div>
          </div>
          <div className="space-y-4">
            <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3">
              <Skeleton className="h-3 w-24 mb-2" />
              <Skeleton className="h-10 w-full" />
            </div>
            <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4">
              <Skeleton className="h-8 w-72 mb-3" />
              <Skeleton className="h-10 w-full mb-3" />
              <Skeleton className="h-24 w-full mb-3" />
              <Skeleton className="h-40 w-full" />
            </div>
          </div>
        </div>
      </>
    );
  }

  if (!selectedSessionPatient) {
    return (
      <>
        <PageHeader
          title="Quick Prescribe"
          breadcrumbs={[{ label: "Quick Prescribe" }]}
          actions={(
            <HeaderDatePicker
              date={selectedDate}
              onChange={setSelectedDate}
            />
          )}
          layout="breadcrumb-left"
          isPinned={isHeaderPinned}
          onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        />

        <div className={`px-4 pb-6 ${isHeaderPinned ? "pt-4" : ""}`}>
          {/* Doctor Card + Stats Row */}
          <div className="flex items-start gap-4 mb-5 flex-wrap">
            <div className="flex items-center gap-4 flex-wrap">
              <div className="flex items-center gap-3 border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 px-4 py-3">
                <Avatar className="h-10 w-10">
                  <AvatarFallback className="text-white text-xs" style={{ backgroundColor: "var(--brand-primary)", fontWeight: 700 }}>{currentDoctor.avatar}</AvatarFallback>
                </Avatar>
                <div>
                  <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{currentDoctor.name}</p>
                  <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">{currentDoctor.speciality} &middot; {currentDoctor.branch}</p>
                </div>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.625rem] bg-green-500/10 text-green-600 dark:text-green-400 ml-2" style={{ fontWeight: 500 }}>
                  <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" /> Online
                </span>
              </div>
              <div className="flex items-center gap-3 flex-wrap">
                {[
                  { label: isToday ? "Today's Patients" : "Selected Patients", value: sessionStats.total, color: "var(--brand-primary)" },
                  { label: "Active Queue", value: sessionStats.active, color: "#f59e0b" },
                  { label: "Completed", value: sessionStats.completed, color: "#10b981" },
                ].map((s) => (
                  <div key={s.label} className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 px-4 py-2.5 text-center min-w-[100px]">
                    <p className="text-xl" style={{ fontWeight: 700, color: s.color }}>{s.value}</p>
                    <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>{s.label}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Session Search */}
          <div className="mb-4 max-w-md">
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
              <Search className="w-4 h-4 text-gray-400 dark:text-zinc-500 shrink-0" />
              <input
                value={sessionSearch}
                onChange={(e) => setSessionSearch(e.target.value)}
                placeholder="Search by patient name, token, or complaint..."
                className="flex-1 bg-transparent text-sm text-gray-900 dark:text-white placeholder:text-gray-300 dark:placeholder:text-zinc-600 outline-none"
                autoFocus
              />
              {sessionSearch && (
                <button
                  onClick={() => setSessionSearch("")}
                  className="text-gray-400 hover:text-gray-600 dark:hover:text-zinc-300 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Session Patients Grid */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {boardLoading ? (
              Array.from({ length: 8 }).map((_, idx) => (
                <div
                  key={`patient-shimmer-${idx}`}
                  className="flex flex-col rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-center gap-3">
                      <Skeleton className="h-10 w-10 rounded-full" />
                      <div className="flex-1 space-y-1.5">
                        <Skeleton className="h-3.5 w-2/3" />
                        <Skeleton className="h-2.5 w-1/2" />
                      </div>
                    </div>
                    <Skeleton className="h-2.5 w-full" />
                    <Skeleton className="h-2.5 w-5/6" />
                    <div className="flex items-center gap-2 pt-1">
                      <Skeleton className="h-5 w-16 rounded-md" />
                      <Skeleton className="h-5 w-12 rounded-md" />
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-gray-100 dark:border-zinc-800 flex items-center justify-between">
                      <Skeleton className="h-2.5 w-12" />
                      <Skeleton className="h-2.5 w-16" />
                    </div>
                  </div>
                </div>
              ))
            ) : (
            filteredSession.map((sp) => {
              const sc = statusConfig[sp.status] || statusConfig["Waiting"];
              const isSaved = savedMap[sp.consultationId];
              return (
                <button
                  key={sp.consultationId}
                  onClick={() => selectSessionPatient(sp)}
                  className="flex flex-col border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 p-4 text-left hover:border-[var(--brand-primary)]/40 hover:shadow-md transition-all group cursor-pointer"
                >
                  <div className="flex items-center gap-3 mb-3">
                    <Avatar className="h-10 w-10 shrink-0">
                      <AvatarFallback className="text-white text-[0.625rem]" style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}>
                        {sp.patientName.split(" ").map((n) => n[0]).join("").slice(0, 2)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 600 }}>{sp.patientName}</span>
                      </div>
                      <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                        {sp.patientAge}y / {sp.patientGender.charAt(0)} &middot; {sp.tokenNo}
                      </p>
                    </div>
                    {sp.mode === "Video" && <Video className="w-4 h-4 text-blue-500 shrink-0" />}
                  </div>

                  <p className="text-xs text-gray-500 dark:text-zinc-400 line-clamp-2 mb-3 flex-1">{sp.chiefComplaint}</p>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[0.625rem] ${sc.bg} ${sc.text}`} style={{ fontWeight: 500 }}>
                      <span className={`w-1.5 h-1.5 rounded-full ${sc.dot}`} />
                      {sc.label}
                    </span>
                    <Badge variant="outline" className="text-[0.5625rem] px-1.5 py-0">{sp.type}</Badge>
                    {isSaved && (
                      <span className="inline-flex items-center gap-0.5 text-[0.5625rem] text-green-600 dark:text-green-400" style={{ fontWeight: 500 }}>
                        <CheckCircle2 className="w-3 h-3" /> {isSaved} Rx
                      </span>
                    )}
                    {!isSaved && sp.prescriptions > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-[0.5625rem] text-purple-600 dark:text-purple-400" style={{ fontWeight: 500 }}>
                        <Pill className="w-3 h-3" /> {sp.prescriptions}
                      </span>
                    )}
                  </div>

                  {/* Hover indicator */}
                  <div className="mt-3 pt-2.5 border-t border-gray-100 dark:border-zinc-800 flex items-center justify-between">
                    <span className="text-[0.625rem] text-gray-300 dark:text-zinc-600">{sp.startTime || "—"}</span>
                    <span className="text-[0.625rem] group-hover:text-[var(--brand-primary)] text-gray-300 dark:text-zinc-600 flex items-center gap-1 transition-colors" style={{ fontWeight: 500 }}>
                      Prescribe <ArrowRight className="w-3 h-3" />
                    </span>
                  </div>
                </button>
              );
            }))}
          </div>

          {!boardLoading && filteredSession.length === 0 && (
            <div className="py-16 text-center text-gray-400 dark:text-zinc-500">
              <ClipboardList className="w-8 h-8 mx-auto mb-3 opacity-40" />
              <p className="text-sm" style={{ fontWeight: 500 }}>
                No patients found in {isToday ? "today's" : selectedDateLabel}&nbsp;session
              </p>
            </div>
          )}
        </div>
      </>
    );
  }

  // ═══ VIEW 2: FULL-WIDTH PRESCRIPTION PANEL ═══
  const sc = statusConfig[selectedSessionPatient.status] || statusConfig["Waiting"];

  return (
    <>
      <PageHeader
        title="Quick Prescribe"
        breadcrumbs={[
          { label: "Session", onClick: goBack },
          { label: selectedSessionPatient.patientName },
        ]}
        actions={[
          { label: "Educate", icon: PenTool, onClick: () => setShowEducationCanvas(true), variant: "outline" as const },
          { label: "Preview", icon: Eye, onClick: () => setShowPreview(true), variant: "outline" as const },
          { label: "Save Prescription", icon: Save, onClick: handleSave, variant: "primary" as const },
          { label: "Print", icon: Printer, onClick: handlePrint, variant: "outline" as const },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-6 ${isHeaderPinned ? "pt-4" : ""}`}>
        {/* ── Top Bar: Back + Patient Info + Next ── */}
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 p-3 mb-4">
          <div className="flex items-center gap-3">
            {/* Back button */}
            <button
              onClick={goBack}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs text-gray-600 dark:text-zinc-300 border border-gray-200 dark:border-zinc-700 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors shrink-0"
              style={{ fontWeight: 500 }}
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back
            </button>

            {/* Patient info */}
            <Avatar className="h-9 w-9 shrink-0">
              <AvatarFallback className="text-white text-[0.625rem]" style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}>{initials}</AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{selectedSessionPatient.patientName}</span>
                <Badge variant="outline" className="text-[0.5625rem] px-1.5 py-0">{selectedSessionPatient.tokenNo}</Badge>
                <Badge variant="outline" className="text-[0.5625rem] px-1.5 py-0">{selectedSessionPatient.patientCode}</Badge>
                <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[0.5625rem] ${sc.bg} ${sc.text}`} style={{ fontWeight: 500 }}>
                  <span className={`w-1.5 h-1.5 rounded-full ${sc.dot}`} />
                  {sc.label}
                </span>
              </div>
              <div className="flex items-center gap-3 text-[0.6875rem] text-gray-400 dark:text-zinc-500 mt-0.5 flex-wrap">
                <span>{selectedSessionPatient.patientAge}y / {selectedSessionPatient.patientGender}</span>
                <span className="text-gray-200 dark:text-zinc-700">|</span>
                <span className="truncate">{selectedSessionPatient.chiefComplaint}</span>
                {selectedPatient?.phone && (
                  <>
                    <span className="text-gray-200 dark:text-zinc-700">|</span>
                    <span className="flex items-center gap-1"><Phone className="w-3 h-3" />{selectedPatient.phone}</span>
                  </>
                )}
                {selectedPatient?.bloodGroup && (
                  <>
                    <span className="text-gray-200 dark:text-zinc-700">|</span>
                    <span className="flex items-center gap-1"><Hash className="w-3 h-3" />{selectedPatient.bloodGroup}</span>
                  </>
                )}
              </div>
            </div>

            {/* Allergies */}
            {selectedPatient && selectedPatient.allergies.length > 0 && (
              <div className="flex items-center gap-1 shrink-0">
                <AlertCircle className="w-3.5 h-3.5 text-red-500" />
                <div className="flex gap-1">
                  {selectedPatient.allergies.map((a) => (
                    <span key={a} className="text-[0.5625rem] px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400" style={{ fontWeight: 500 }}>{a}</span>
                  ))}
                </div>
              </div>
            )}

            {/* Patient counter */}
            <span className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 shrink-0" style={{ fontWeight: 500 }}>
              {currentIdx + 1} / {sessionPatients.length}
            </span>

            {/* Next Session button */}
            <Button
              variant="outline"
              size="sm"
              onClick={goToNextPatient}
              disabled={currentIdx >= sessionPatients.length - 1}
              className="text-xs shrink-0 gap-1.5"
            >
              Next Patient <SkipForward className="w-3.5 h-3.5" />
            </Button>
          </div>

          {/* Vitals + History strip */}
          {(selectedSessionPatient.vitals || (selectedPatient && (selectedPatient.medicalHistory.length > 0 || selectedPatient.currentMedications.length > 0))) && (
            <div className="flex items-center gap-4 mt-2.5 pt-2.5 border-t border-gray-100 dark:border-zinc-800 flex-wrap">
              {selectedSessionPatient.vitals && (
                <>
                  {[
                    { label: "BP", value: selectedSessionPatient.vitals.bp, unit: "mmHg" },
                    { label: "Pulse", value: selectedSessionPatient.vitals.pulse, unit: "bpm" },
                    { label: "Temp", value: selectedSessionPatient.vitals.temp, unit: "°F" },
                    { label: "SpO2", value: selectedSessionPatient.vitals.spo2, unit: "%" },
                    { label: "Wt", value: selectedSessionPatient.vitals.weight, unit: "kg" },
                  ].map((v) => (
                    <div key={v.label} className="flex items-center gap-1 text-[0.6875rem]">
                      <span className="text-gray-400 dark:text-zinc-500">{v.label}:</span>
                      <span className="text-gray-800 dark:text-zinc-200" style={{ fontWeight: 600 }}>{v.value}</span>
                      <span className="text-gray-300 dark:text-zinc-600 text-[0.5625rem]">{v.unit}</span>
                    </div>
                  ))}
                  {selectedPatient && (selectedPatient.medicalHistory.length > 0 || selectedPatient.currentMedications.length > 0) && (
                    <span className="text-gray-200 dark:text-zinc-700">|</span>
                  )}
                </>
              )}
              {selectedPatient?.medicalHistory.map((h) => (
                <span key={h} className="text-[0.625rem] px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-400" style={{ fontWeight: 500 }}>{h}</span>
              ))}
              {selectedPatient?.currentMedications.map((m) => (
                <span key={m} className="text-[0.625rem] px-1.5 py-0.5 rounded bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-300" style={{ fontWeight: 500 }}>{m}</span>
              ))}
            </div>
          )}
        </div>

        {/* Success Banner */}
        {savedSuccess && (
          <div className="flex items-center gap-3 px-4 py-3 rounded-lg bg-green-50 dark:bg-green-900/10 border border-green-200 dark:border-green-800/50 mb-4">
            <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400 shrink-0" />
            <div className="flex-1">
              <p className="text-sm text-green-800 dark:text-green-300" style={{ fontWeight: 600 }}>Prescription Saved!</p>
              <p className="text-[0.6875rem] text-green-600 dark:text-green-400">{items.length} medication(s) saved for {selectedSessionPatient.patientName}</p>
            </div>
            {currentIdx < sessionPatients.length - 1 && (
              <Button variant="outline" size="sm" className="text-[0.6875rem] border-green-300 dark:border-green-700 text-green-700 dark:text-green-400" onClick={goToNextPatient}>
                Next Patient <ArrowRight className="w-3 h-3 ml-1" />
              </Button>
            )}
          </div>
        )}

        {detailLoading && (
          <div className="mb-4 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
            <div className="h-1 bg-gradient-to-r from-transparent via-[var(--brand-primary)]/45 to-transparent" />
            <div className="p-4 space-y-3">
              <Skeleton className="h-3 w-40" />
              <Skeleton className="h-10 w-full" />
              <div className="grid grid-cols-2 gap-3">
                <Skeleton className="h-24" />
                <Skeleton className="h-24" />
              </div>
            </div>
          </div>
        )}

        {/* Diagnosis */}
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 p-3 mb-4">
          <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Diagnosis</Label>
          <Input
            value={diagnosis}
            onChange={(e) => setDiagnosis(e.target.value)}
            placeholder="e.g., Essential Hypertension (I10), Type 2 Diabetes (E11.9)"
          />
        </div>

        {/* ── MODE TABS ── */}
        <div>
          <div className="space-y-4">
            {/* Tab selector */}
            <div className="flex items-center gap-1 p-1 bg-gray-100 dark:bg-zinc-900 rounded-lg w-fit">
              {([
                { id: "smart" as PrescribeMode, label: "Smart Prescribe", icon: Sparkles },
                { id: "manual" as PrescribeMode, label: "Manual Entry", icon: PenLine },
                { id: "ai" as PrescribeMode, label: "AI Prescribe", icon: Brain },
                { id: "history" as PrescribeMode, label: "History", icon: Clock },
              ]).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setPrescribeMode(tab.id)}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs transition-all ${
                    prescribeMode === tab.id
                      ? "bg-white dark:bg-zinc-800 text-gray-900 dark:text-white shadow-sm"
                      : "text-gray-500 dark:text-zinc-400 hover:text-gray-700 dark:hover:text-zinc-300"
                  }`}
                  style={{ fontWeight: prescribeMode === tab.id ? 600 : 500 }}
                >
                  <tab.icon className="w-3.5 h-3.5" style={prescribeMode === tab.id ? { color: "var(--brand-primary)" } : {}} />
                  {tab.label}
                  {tab.id === "ai" && (
                    <span className="text-[0.5rem] px-1 py-0 rounded bg-gradient-to-r from-purple-500 to-pink-500 text-white uppercase" style={{ fontWeight: 700 }}>Beta</span>
                  )}
                </button>
              ))}
            </div>

            {/* ── SMART MODE — Single-input inline autocomplete ── */}
            {prescribeMode === "smart" && (
              <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950">
                {/* Header */}
                <div className="flex items-center gap-2 px-4 py-2.5 border-b border-gray-100 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/50 rounded-t-lg">
                  <Sparkles className="w-3.5 h-3.5" style={{ color: "var(--brand-primary)" }} />
                  <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>
                    {editingItemId ? "Editing — modify and press Enter" : "Type naturally — suggestions adapt as you type"}
                  </span>
                  {smartCtx.context !== "medication" && smartCtx.context !== "freetext" && (
                    <span className="ml-auto text-[0.5625rem] px-1.5 py-0.5 rounded bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]" style={{ fontWeight: 600 }}>
                      {smartCtx.context === "instructions" && !smartInput.includes(" - ") ? "Optional" : "Next"}: {contextLabel}
                    </span>
                  )}
                  {editingItemId && (
                    <button onClick={() => { setEditingItemId(null); setSmartInput(""); }} className="ml-auto text-[0.625rem] text-red-500 hover:text-red-600" style={{ fontWeight: 500 }}>Cancel</button>
                  )}
                </div>

                {/* Input area */}
                <div className="relative p-4">
                  <div className="flex items-center gap-3">
                    <span className="text-2xl shrink-0" style={{ fontWeight: 700, fontFamily: "serif", color: "var(--brand-primary)" }}>℞</span>
                    <div className="relative flex-1 min-w-0">
                      <input
                        ref={smartInputRef}
                        value={smartInput}
                        onChange={(e) => handleSmartInputChange(e.target.value)}
                        onKeyDown={handleSmartKeyDown}
                        placeholder="Start typing — e.g. Para → Tab → 650mg → Tab → 1-0-1 → Tab → 5 days → Enter"
                        className="w-full bg-transparent text-base text-gray-900 dark:text-white placeholder:text-gray-300 dark:placeholder:text-zinc-600 outline-none relative z-10"
                        autoFocus
                      />
                      {/* Ghost text overlay */}
                      {ghostText && (
                        <span className="absolute left-0 top-1/2 -translate-y-1/2 text-base text-gray-300 dark:text-zinc-600 pointer-events-none whitespace-nowrap z-0">
                          <span className="invisible">{smartInput}</span>
                          <span>{ghostText}</span>
                        </span>
                      )}
                    </div>
                    {smartInput && (
                      <button onClick={addSmartItem} className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs text-white transition-colors" style={{ backgroundColor: "var(--brand-primary)", fontWeight: 500 }}>
                        <CornerDownLeft className="w-3.5 h-3.5" />
                        {editingItemId ? "Update" : "Add"}
                      </button>
                    )}
                  </div>

                  {/* Suggestion chips */}
                  {smartChips.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-gray-100 dark:border-zinc-800">
                      <div className="flex items-center gap-1.5 mb-2">
                        <span className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>{contextLabel}</span>
                        <span className="text-[0.5625rem] text-gray-300 dark:text-zinc-600">— Tab to accept, ↑↓ to navigate</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {smartChips.map((chip, idx) => {
                          const isSelected = idx === smartChipIdx;
                          return (
                            <button
                              key={chip}
                              onMouseDown={(e) => { e.preventDefault(); acceptChip(chip); }}
                              className={`px-2.5 py-1 rounded-md text-xs transition-all border ${
                                isSelected
                                  ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] dark:text-[#5bc0eb] shadow-sm"
                                  : "border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-600 dark:text-zinc-300 hover:border-gray-300 dark:hover:border-zinc-600"
                              }`}
                              style={{ fontWeight: isSelected ? 600 : 400 }}
                            >
                              {chip}
                              {smartCtx.context === "frequency" && freqMap[chip] && (
                                <span className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 ml-1">({freqMap[chip]})</span>
                              )}
                              {smartCtx.context === "medication" && (() => {
                                const med = medicationDB.find((m) => m.name === chip);
                                const stockTag = med?.status === "Out of Stock"
                                  ? " · Out of Stock"
                                  : med?.status === "Low Stock"
                                    ? " · Low Stock"
                                    : "";
                                return med ? <span className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 ml-1">{med.type} · {med.strengths[0]}{stockTag}</span> : null;
                              })()}
                              {isSelected && <span className="text-[0.5625rem] ml-1.5 opacity-60">Tab↵</span>}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Format hint */}
                <div className="px-4 py-2 border-t border-gray-100 dark:border-zinc-800 bg-gray-50/50 dark:bg-zinc-900/30 rounded-b-lg flex items-center gap-4 text-[0.5625rem] text-gray-400 dark:text-zinc-500 flex-wrap">
                  <span><kbd className="px-1 py-0.5 rounded bg-gray-200 dark:bg-zinc-700 text-gray-600 dark:text-zinc-300 text-[0.5rem]" style={{ fontWeight: 600 }}>Tab</kbd> Accept suggestion</span>
                  <span><kbd className="px-1 py-0.5 rounded bg-gray-200 dark:bg-zinc-700 text-gray-600 dark:text-zinc-300 text-[0.5rem]" style={{ fontWeight: 600 }}>↑↓</kbd> Navigate chips</span>
                  <span><kbd className="px-1 py-0.5 rounded bg-gray-200 dark:bg-zinc-700 text-gray-600 dark:text-zinc-300 text-[0.5rem]" style={{ fontWeight: 600 }}>Enter</kbd> Add to prescription</span>
                  <span><span style={{ fontWeight: 600 }}>Flow:</span> Para<kbd className="px-1 py-0.5 rounded bg-gray-200 dark:bg-zinc-700 text-gray-600 dark:text-zinc-300 text-[0.5rem] mx-0.5">Tab</kbd>→ 6<kbd className="px-1 py-0.5 rounded bg-gray-200 dark:bg-zinc-700 text-gray-600 dark:text-zinc-300 text-[0.5rem] mx-0.5">Tab</kbd>→ 1<kbd className="px-1 py-0.5 rounded bg-gray-200 dark:bg-zinc-700 text-gray-600 dark:text-zinc-300 text-[0.5rem] mx-0.5">Tab</kbd>→<kbd className="px-1 py-0.5 rounded bg-gray-200 dark:bg-zinc-700 text-gray-600 dark:text-zinc-300 text-[0.5rem] mx-0.5">Enter</kbd></span>
                </div>
              </div>
            )}

            {/* ── MANUAL MODE ── */}
            {prescribeMode === "manual" && (
              <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 p-4">
                <div className="flex items-center gap-2 mb-4">
                  <PenLine className="w-4 h-4" style={{ color: "var(--brand-primary)" }} />
                  <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>Manual Entry — Fill in each field</span>
                </div>
                <div className="grid md:grid-cols-3 gap-3">
                  <div className="md:col-span-2">
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Medication Name *</Label>
                    <Input value={manMedication} onChange={(e) => setManMedication(e.target.value)} placeholder="e.g., Amlodipine" />
                  </div>
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Type</Label>
                    <Select value={manType} onValueChange={setManType}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>{medTypes.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Dosage / Strength</Label>
                    <Input value={manDosage} onChange={(e) => setManDosage(e.target.value)} placeholder="e.g., 5mg" />
                  </div>
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Frequency</Label>
                    <Select value={manFrequency} onValueChange={setManFrequency}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>{freqOptions.map((f) => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Route</Label>
                    <Select value={manRoute} onValueChange={setManRoute}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>{routeOptions.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Duration</Label>
                    <Input value={manDuration} onChange={(e) => setManDuration(e.target.value)} placeholder="e.g., 5 days" />
                  </div>
                  <div className="md:col-span-2">
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Instructions</Label>
                    <Input value={manInstructions} onChange={(e) => setManInstructions(e.target.value)} placeholder="e.g., After meals, before breakfast" />
                  </div>
                </div>
                <div className="mt-4 flex justify-end">
                  <Button onClick={addManualItem} size="sm" className="text-xs gap-1.5" style={{ backgroundColor: "var(--brand-primary)" }}>
                    <Plus className="w-3.5 h-3.5" /> Add Medication
                  </Button>
                </div>
              </div>
            )}

            {/* ── AI MODE ── */}
            {prescribeMode === "history" && (
              <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                <div className="xl:col-span-2 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
                  <div className="px-4 py-3 border-b border-gray-100 dark:border-zinc-800 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-[var(--brand-primary)]" />
                      <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                        Prescription History
                      </span>
                    </div>
                    <Badge variant="outline" className="text-[0.625rem] px-1.5 py-0">
                      {currentPatientHistoryRows.length} Visits
                    </Badge>
                  </div>
                  <div className="p-3 space-y-2 max-h-[520px] overflow-y-auto">
                    {historyLoading ? (
                      Array.from({ length: 4 }).map((_, idx) => (
                        <div
                          key={`history-shimmer-${idx}`}
                          className="rounded-lg border border-gray-200 dark:border-zinc-800 p-3"
                        >
                          <Skeleton className="h-4 w-44 mb-2" />
                          <Skeleton className="h-3 w-72 mb-2" />
                          <Skeleton className="h-3 w-56" />
                        </div>
                      ))
                    ) : currentPatientHistoryRows.length === 0 ? (
                      <div className="py-10 text-center text-gray-400 dark:text-zinc-500">
                        <ClipboardList className="w-8 h-8 mx-auto mb-2 opacity-40" />
                        <p className="text-sm" style={{ fontWeight: 500 }}>No prescription history available</p>
                      </div>
                    ) : (
                      currentPatientHistoryRows.map((row) => {
                        const rowStatus = toHistoryStatus(row.status);
                        const rowStatusConfig = statusConfig[rowStatus] || statusConfig["Waiting"];
                        return (
                          <div
                            key={row.id}
                            className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50/40 dark:bg-zinc-900/30 p-3"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                                {formatHistoryDate(row.appointmentDate)}
                              </span>
                              <Badge variant="outline" className="text-[0.625rem] px-1.5 py-0">
                                {row.tokenNumber || "—"}
                              </Badge>
                              <Badge variant="outline" className="text-[0.625rem] px-1.5 py-0">
                                {row.visitType === "Teleconsultation" ? "Video" : "In-Person"}
                              </Badge>
                              <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[0.5625rem] ${rowStatusConfig.bg} ${rowStatusConfig.text}`} style={{ fontWeight: 500 }}>
                                <span className={`w-1.5 h-1.5 rounded-full ${rowStatusConfig.dot}`} />
                                {rowStatus}
                              </span>
                              <span className="ml-auto text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                                {row.startTime || "—"}
                              </span>
                            </div>

                            <div className="mt-2 text-xs text-gray-600 dark:text-zinc-400 flex flex-wrap gap-x-3 gap-y-1">
                              <span><span style={{ fontWeight: 600 }}>Doctor:</span> {row.doctorName}</span>
                              <span><span style={{ fontWeight: 600 }}>Dept:</span> {row.departmentName}</span>
                              <span><span style={{ fontWeight: 600 }}>Rx:</span> {row.prescriptionCount ?? 0}</span>
                            </div>

                            {row.reason && (
                              <p className="mt-1.5 text-[0.6875rem] text-gray-500 dark:text-zinc-400 line-clamp-2">
                                {row.reason}
                              </p>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
                    <div className="px-4 py-3 border-b border-gray-100 dark:border-zinc-800 flex items-center gap-2">
                      <Activity className="w-4 h-4 text-[var(--brand-primary)]" />
                      <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                        EMR Snapshot
                      </span>
                    </div>
                    <div className="p-3 space-y-3">
                      <div>
                        <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                          Allergies
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {selectedPatient?.allergies?.length ? selectedPatient.allergies.map((allergy) => (
                            <span key={allergy} className="text-[0.625rem] px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400" style={{ fontWeight: 500 }}>
                              {allergy}
                            </span>
                          )) : (
                            <span className="text-xs text-gray-400 dark:text-zinc-500">No known allergies</span>
                          )}
                        </div>
                      </div>

                      <div>
                        <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                          Medical History
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {selectedPatient?.medicalHistory?.length ? selectedPatient.medicalHistory.map((entry) => (
                            <span key={entry} className="text-[0.625rem] px-1.5 py-0.5 rounded bg-violet-50 dark:bg-violet-900/25 text-violet-700 dark:text-violet-300" style={{ fontWeight: 500 }}>
                              {entry}
                            </span>
                          )) : (
                            <span className="text-xs text-gray-400 dark:text-zinc-500">No major history captured</span>
                          )}
                        </div>
                      </div>

                      <div>
                        <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                          Current Medications
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {selectedPatient?.currentMedications?.length ? selectedPatient.currentMedications.map((entry) => (
                            <span key={entry} className="text-[0.625rem] px-1.5 py-0.5 rounded bg-gray-100 dark:bg-zinc-800 text-gray-700 dark:text-zinc-300" style={{ fontWeight: 500 }}>
                              {entry}
                            </span>
                          )) : (
                            <span className="text-xs text-gray-400 dark:text-zinc-500">No active medications listed</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3">
                    <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-2" style={{ fontWeight: 600 }}>
                      Current Consultation Summary
                    </p>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-md border border-gray-200 dark:border-zinc-800 p-2">
                        <p className="text-gray-400 dark:text-zinc-500 text-[0.625rem]">Diagnosis</p>
                        <p className="text-gray-800 dark:text-zinc-200 mt-1 line-clamp-2" style={{ fontWeight: 500 }}>
                          {diagnosis || "Not entered"}
                        </p>
                      </div>
                      <div className="rounded-md border border-gray-200 dark:border-zinc-800 p-2">
                        <p className="text-gray-400 dark:text-zinc-500 text-[0.625rem]">Draft Medications</p>
                        <p className="text-gray-800 dark:text-zinc-200 mt-1" style={{ fontWeight: 600 }}>
                          {items.length}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {prescribeMode === "ai" && (
              <div className="space-y-4">
                {/* ══ STEP INDICATOR ══ */}
                

                {/* ══ RECORDING SECTION ══ */}
                <div className="border border-gray-200 dark:border-zinc-800 rounded-xl bg-white dark:bg-zinc-950 overflow-hidden">
                  {/* Header */}
                  <div className="flex items-center gap-3 px-4 py-3 border-b border-gray-100 dark:border-zinc-800">
                    <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: "color-mix(in srgb, var(--brand-primary) 8%, transparent)" }}>
                      <Brain className="w-4 h-4" style={{ color: "var(--brand-primary)" }} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>AI Audio Processing</span>
                        <span className="text-[0.5625rem] px-1.5 py-0.5 rounded-full text-white uppercase" style={{ fontWeight: 700, backgroundColor: "var(--brand-primary)" }}>Beta</span>
                      </div>
                      <p className="text-xs text-gray-400 dark:text-zinc-500 mt-0.5">Record doctor-patient conversation, then process with AI</p>
                    </div>
                    {aiRecording && (
                      <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/40">
                        <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                        <span className="text-xs text-red-600 dark:text-red-400 tabular-nums" style={{ fontWeight: 600 }}>{formatTime(aiElapsed)}</span>
                      </div>
                    )}
                  </div>

                  {/* Recording Controls */}
                  <div className="p-5">
                    <div className="flex items-center gap-5">
                      {/* Mic button */}
                      <button
                        onClick={() =>
                          aiRecording
                            ? void stopAiRecording()
                            : void startAiRecording(aiSessionMode)
                        }
                        disabled={aiProcessing}
                        className={`w-16 h-16 rounded-full flex items-center justify-center transition-all shrink-0 ${
                          aiRecording
                            ? "bg-red-500 hover:bg-red-600 shadow-lg shadow-red-500/25"
                            : aiProcessing
                              ? "bg-gray-200 dark:bg-zinc-700 cursor-not-allowed"
                              : "hover:opacity-90 shadow-lg"
                        }`}
                        style={!aiRecording && !aiProcessing ? { backgroundColor: "var(--brand-primary)", boxShadow: "0 8px 24px color-mix(in srgb, var(--brand-primary) 25%, transparent)" } : {}}
                      >
                        {aiRecording ? (
                          <MicOff className="w-6 h-6 text-white" />
                        ) : aiProcessing ? (
                          <Brain className="w-6 h-6 text-gray-400 dark:text-zinc-500 animate-spin" />
                        ) : (
                          <Mic className="w-6 h-6 text-white" />
                        )}
                      </button>

                      {/* Status & Instructions */}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                          {aiRecording
                            ? "Recording consultation..."
                            : aiProcessing
                              ? "AI is analyzing..."
                              : aiHasRetriableRecording
                                ? "Saved recording ready"
                                : "Ready to record"}
                        </p>
                        <p className="text-xs text-gray-400 dark:text-zinc-500 mt-0.5">
                          {aiRecording
                            ? "Speak naturally. Click to stop and generate prescription. Recording continues while this tab is in the background on supported desktop browsers."
                            : aiProcessing
                              ? "Extracting medications, symptoms & clinical data from transcript"
                              : aiHasRetriableRecording
                                ? "You can replay or reprocess the same saved audio."
                                : "Click the mic and begin the consultation with your patient"}
                        </p>
                        {aiBackgroundMessage && (
                          <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
                            {aiBackgroundMessage}
                          </p>
                        )}
                        {!aiRecording && !aiProcessing && aiHasRetriableRecording && (
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={continueAiRecording}
                              className="h-8 text-xs gap-1.5"
                            >
                              <Play className="w-3.5 h-3.5" />
                              Continue Recording
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={clearAndStartNewAiRecording}
                              className="h-8 text-xs gap-1.5"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              Clear & Start New
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={retryAiProcessing}
                              className="h-8 text-xs gap-1.5 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              Retry Processing
                            </Button>
                            {aiPlaybackRecording?.url && (
                              <>
                                <audio controls src={aiPlaybackRecording.url} className="h-8" />
                                <a
                                  href={aiPlaybackRecording.url}
                                  download={aiPlaybackRecording.fileName || `consultation-audio-${new Date().toISOString().replace(/[:.]/g, "-")}.webm`}
                                  className="inline-flex items-center text-xs text-blue-600 dark:text-blue-400 hover:underline"
                                  style={{ fontWeight: 600 }}
                                >
                                  Download Recording
                                </a>
                              </>
                            )}
                          </div>
                        )}

                        {/* Live audio waveform */}
                        {aiRecording && (
                          <div className="mt-3 space-y-2">
                            <div className="relative h-[84px] rounded-lg border border-gray-200 dark:border-zinc-800 bg-[linear-gradient(180deg,color-mix(in srgb, var(--brand-primary) 8%, transparent),color-mix(in srgb, var(--brand-primary) 2%, transparent))] dark:bg-[linear-gradient(180deg,color-mix(in srgb, var(--brand-primary) 14.0%, transparent),color-mix(in srgb, var(--brand-primary) 4%, transparent))] px-2 py-2 overflow-hidden">
                              <div className="absolute inset-x-0 top-1/2 border-t border-dashed border-gray-200 dark:border-zinc-800" />
                              <div
                                className="relative z-10 h-full w-full"
                                aria-label="Live microphone waveform"
                              >
                                <VoiceVisualizer
                                  controls={aiVoiceVisualizer}
                                  width="100%"
                                  height={68}
                                  onlyRecording
                                  isControlPanelShown={false}
                                  isDefaultUIShown={false}
                                  isProgressIndicatorShown={false}
                                  isProgressIndicatorOnHoverShown={false}
                                  isAudioProcessingTextShown={false}
                                  animateCurrentPick
                                  backgroundColor="transparent"
                                  mainBarColor={
                                    aiAudioQuality?.status === "poor"
                                      ? "#ef4444"
                                      : aiAudioQuality?.status === "fair"
                                        ? "#f59e0b"
                                        : aiAudioQuality?.status === "excellent"
                                          ? "#10b981"
                                          : "#915287"
                                  }
                                  secondaryBarColor="rgba(148, 163, 184, 0.38)"
                                  barWidth={2}
                                  gap={2}
                                  rounded={4}
                                  mainContainerClassName="h-full w-full"
                                  canvasContainerClassName="h-full w-full"
                                />
                              </div>
                            </div>

                            {aiAudioQuality && (
                              <div className="flex flex-wrap items-center gap-2 text-[0.6875rem]">
                                <span
                                  className="inline-flex items-center gap-1 rounded-full px-2 py-1"
                                  style={{
                                    fontWeight: 600,
                                    color:
                                      aiAudioQuality.status === "poor"
                                        ? "#dc2626"
                                        : aiAudioQuality.status === "fair"
                                          ? "#d97706"
                                          : aiAudioQuality.status === "excellent"
                                            ? "#059669"
                                            : "#1d4ed8",
                                    backgroundColor:
                                      aiAudioQuality.status === "poor"
                                        ? "#fef2f2"
                                        : aiAudioQuality.status === "fair"
                                          ? "#fff7ed"
                                          : aiAudioQuality.status === "excellent"
                                            ? "#ecfdf5"
                                            : "#eff6ff",
                                  }}
                                >
                                  <Activity className="w-3 h-3" />
                                  {aiAudioQuality.status.charAt(0).toUpperCase() + aiAudioQuality.status.slice(1)} signal
                                </span>
                                <span className="text-gray-500 dark:text-zinc-400">
                                  Score {aiAudioQuality.score}/100
                                </span>
                                <span className="text-gray-500 dark:text-zinc-400">
                                  Noise {(aiAudioQuality.noiseFloor * 100).toFixed(1)}%
                                </span>
                                <span className="text-gray-500 dark:text-zinc-400">
                                  Speech {(aiAudioQuality.speechRatio * 100).toFixed(0)}%
                                </span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Stop button */}
                      {aiRecording && (
                        <div className="shrink-0 flex items-center gap-2">
                          <span className="text-xs text-gray-500 dark:text-zinc-400 tabular-nums">
                            Duration {formatTime(aiElapsed)}
                          </span>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={stopAiRecording}
                            className="text-xs h-8 gap-1.5 border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 shrink-0"
                          >
                            <MicOff className="w-3.5 h-3.5" /> Stop & Generate
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>

                  {aiSessionMode === "audio_test" && aiAudioQuality && (
                    <div className="border-t border-gray-100 dark:border-zinc-800 px-4 py-4 bg-gray-50/70 dark:bg-zinc-900/30">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                            Live Audio Quality
                          </p>
                          <p className="text-sm text-gray-900 dark:text-white mt-1" style={{ fontWeight: 600 }}>
                            {aiAudioQuality.status.charAt(0).toUpperCase() + aiAudioQuality.status.slice(1)} · Score {aiAudioQuality.score}/100
                          </p>
                        </div>
                        <div className="w-28 h-2 rounded-full bg-gray-200 dark:bg-zinc-800 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${aiAudioQuality.score}%`,
                              backgroundColor:
                                aiAudioQuality.status === "excellent"
                                  ? "#10b981"
                                  : aiAudioQuality.status === "good"
                                    ? "var(--brand-primary)"
                                    : aiAudioQuality.status === "fair"
                                      ? "#f59e0b"
                                      : "#ef4444",
                            }}
                          />
                        </div>
                      </div>
                      <p className="text-xs text-gray-500 dark:text-zinc-400 mt-3">
                        {aiAudioQuality.recommendation}
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4">
                        {[
                          { label: "RMS", value: aiAudioQuality.rmsLevel.toFixed(3) },
                          { label: "Peak", value: aiAudioQuality.peakLevel.toFixed(3) },
                          { label: "Clipping", value: `${(aiAudioQuality.clippingRatio * 100).toFixed(1)}%` },
                          { label: "Speech", value: `${(aiAudioQuality.speechRatio * 100).toFixed(0)}%` },
                        ].map((metric) => (
                          <div key={metric.label} className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2">
                            <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider">{metric.label}</p>
                            <p className="text-sm text-gray-900 dark:text-white mt-1" style={{ fontWeight: 600 }}>{metric.value}</p>
                          </div>
                        ))}
                      </div>
                      {aiAudioTestRecording && (
                        <div className="mt-4 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3 space-y-2">
                          <div className="flex items-center justify-between gap-3">
                            <p className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                              Test Recording
                            </p>
                            <span className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                              {aiAudioTestRecording.durationSeconds}s · {(aiAudioTestRecording.sizeBytes / 1024).toFixed(1)} KB
                            </span>
                          </div>
                          <audio controls src={aiAudioTestRecording.url} className="w-full h-8" />
                          <a
                            href={aiAudioTestRecording.url}
                            download={`audio-test-${new Date().toISOString().replace(/[:.]/g, "-")}.webm`}
                            className="inline-flex items-center text-xs text-blue-600 dark:text-blue-400 hover:underline"
                            style={{ fontWeight: 600 }}
                          >
                            Download Recording
                          </a>
                        </div>
                      )}
                      {aiAudioTestProcessedRecording && (
                        <div className="mt-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3 space-y-2">
                          <div className="flex items-center justify-between gap-3">
                            <p className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                              Processed Recording
                            </p>
                            <span className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                              {aiAudioTestProcessedRecording.durationSeconds}s · {(aiAudioTestProcessedRecording.sizeBytes / 1024).toFixed(1)} KB
                            </span>
                          </div>
                          <audio controls src={aiAudioTestProcessedRecording.url} className="w-full h-8" />
                          <a
                            href={aiAudioTestProcessedRecording.url}
                            download={aiAudioTestProcessedRecording.fileName ?? `audio-test-processed-${new Date().toISOString().replace(/[:.]/g, "-")}.wav`}
                            className="inline-flex items-center text-xs text-blue-600 dark:text-blue-400 hover:underline"
                            style={{ fontWeight: 600 }}
                          >
                            Download Processed
                          </a>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Live transcript */}
                  {aiSessionMode !== "audio_test" && aiDisplayEntries.length > 0 && (
                    <div className="border-t border-gray-100 dark:border-zinc-800">
                      <div className="flex items-center gap-2 px-4 py-2.5 bg-gray-50/80 dark:bg-zinc-900/40">
                        <Volume2 className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500" />
                        <span className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 600 }}>Live Transcript</span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={aiSession.swapSpeakers}
                          className="ml-auto h-7 text-[0.6875rem] gap-1.5"
                        >
                          <RefreshCw className="w-3 h-3" />
                          {aiSession.isSpeakerMapSwapped ? "Patient -> Doctor" : "Doctor -> Patient"}
                        </Button>
                        <span className="text-xs text-gray-400 dark:text-zinc-500">{aiDisplayEntries.length} lines</span>
                      </div>
                      <div
                        ref={aiTranscriptRef}
                        className="px-4 py-3 max-h-48 overflow-y-auto space-y-2"
                      >
                        {aiDisplayEntries.map((entry) => {
                          const isDoctor = entry.role === "Doctor";
                          return (
                            <div key={entry.id} className={`flex items-start gap-2.5 ${isDoctor ? "" : "pl-5"}`}>
                              <span className={`text-[0.625rem] px-1.5 py-0.5 rounded shrink-0 mt-0.5 ${
                                isDoctor ? "text-white" : "bg-gray-100 dark:bg-zinc-800 text-gray-500 dark:text-zinc-400"
                              }`} style={{
                                fontWeight: 600,
                                ...(isDoctor ? { backgroundColor: "var(--brand-primary)" } : {}),
                              }}>{isDoctor ? "Dr" : "Pt"}</span>
                              <div className="min-w-0">
                                <p className="text-sm text-gray-700 dark:text-zinc-300">{entry.text}</p>
                                {!entry.isFinal && (
                                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 italic">
                                    Listening...
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                        {aiRecording && (
                          <div className="flex items-center gap-2 py-0.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                            <span className="text-xs text-gray-400 dark:text-zinc-500 italic">Listening...</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* ══ AI PROCESSING ANIMATION ══ */}
                {aiProcessing && (
                  <div className="border border-gray-200 dark:border-zinc-800 rounded-xl bg-white dark:bg-zinc-950 p-6">
                    <div className="flex items-center gap-4">
                      <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 animate-pulse" style={{ backgroundColor: "color-mix(in srgb, var(--brand-primary) 8%, transparent)" }}>
                        <Brain className="w-5 h-5 animate-spin" style={{ color: "var(--brand-primary)" }} />
                      </div>
                      <div className="flex-1">
                        <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Analyzing consultation transcript...</p>
                        <p className="text-xs text-gray-400 dark:text-zinc-500 mt-0.5">Extracting medications, dosages & clinical insights</p>
                      </div>
                    </div>
                    <div className="mt-4 space-y-2">
                      {[1, 2, 3].map((i) => (
                        <div key={i} className="h-10 bg-gray-50 dark:bg-zinc-900 rounded-lg animate-pulse" style={{ animationDelay: `${i * 150}ms` }} />
                      ))}
                    </div>
                  </div>
                )}

                {/* ══ AI REPORT GENERATING PROGRESS ══ */}
                {aiSessionMode !== "audio_test" && aiReportGenerating && (
                  <div className="border border-gray-200 dark:border-zinc-800 rounded-xl bg-white dark:bg-zinc-950 p-6">
                    <div className="flex items-center gap-4">
                      <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ backgroundColor: "color-mix(in srgb, var(--brand-primary) 8%, transparent)" }}>
                        <Brain className="w-5 h-5 animate-pulse" style={{ color: "var(--brand-primary)" }} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Generating full prescription report...</p>
                        <div className="flex items-center gap-3 mt-2">
                          <div className="flex-1 h-1.5 bg-gray-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                            <div className="h-full rounded-full transition-all duration-300" style={{ width: `${aiReportProgress}%`, backgroundColor: "var(--brand-primary)" }} />
                          </div>
                          <span className="text-xs text-gray-500 dark:text-zinc-400 tabular-nums shrink-0" style={{ fontWeight: 600 }}>{aiReportProgress}%</span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-1.5">
                          <div className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ backgroundColor: "var(--brand-primary)" }} />
                          <span className="text-xs text-gray-400 dark:text-zinc-500">{aiReportStep}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* ══ AI SUGGESTED PRESCRIPTIONS ══ */}
                {aiSessionMode !== "audio_test" && aiSuggestions.length > 0 && (
                  <div className="border border-gray-200 dark:border-zinc-800 rounded-xl bg-white dark:bg-zinc-950 overflow-hidden">
                    <div className="px-4 py-3 border-b border-gray-100 dark:border-zinc-800 flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ backgroundColor: "color-mix(in srgb, var(--brand-primary) 8%, transparent)" }}>
                          <Wand2 className="w-3.5 h-3.5" style={{ color: "var(--brand-primary)" }} />
                        </div>
                        <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>AI Suggested Prescriptions</span>
                        <Badge variant="outline" className="text-xs px-1.5 py-0 border-gray-200 dark:border-zinc-700">{aiSuggestions.length}</Badge>
                      </div>
                      <Button variant="outline" size="sm" onClick={acceptAllAiSuggestions} className="text-xs h-7 gap-1.5 border-green-200 dark:border-green-800 text-green-700 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-900/20">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Accept All
                      </Button>
                    </div>
                    <div className="divide-y divide-gray-50 dark:divide-zinc-800/50">
                      {aiSuggestions.map((rx) => (
                        <div key={rx.id} className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50/50 dark:hover:bg-zinc-900/30 transition-colors">
                          <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: "#10b98115" }}>
                            <Pill className="w-3.5 h-3.5 text-emerald-500" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{rx.medication}</span>
                              <Badge variant="outline" className="text-[0.625rem] px-1.5 py-0">{rx.type || "Medication"}</Badge>
                              <span className="text-sm text-gray-600 dark:text-zinc-300" style={{ fontWeight: 500 }}>{rx.dosage || "Dose pending"}</span>
                            </div>
                            <div className="flex items-center gap-2 mt-0.5 text-xs text-gray-400 dark:text-zinc-500 flex-wrap">
                              <span>{rx.frequency || "Frequency pending"}</span>
                              {rx.duration && <><span className="text-gray-200 dark:text-zinc-700">·</span><span>{rx.duration}</span></>}
                              {rx.instructions && <><span className="text-gray-200 dark:text-zinc-700">·</span><span className="italic">{rx.instructions}</span></>}
                            </div>
                          </div>
                          <Button variant="outline" size="sm" onClick={() => acceptAiSuggestion(rx)} className="text-xs h-7 gap-1 shrink-0 border-green-200 dark:border-green-800 text-green-700 dark:text-green-400">
                            <Plus className="w-3 h-3" /> Accept
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* ══ AI FULL REPORT ══ */}
                {aiSessionMode !== "audio_test" && showAiDeepReportPanel && displayAiReportData && (
                  <div className="space-y-3">
                    {/* AI Disclaimer */}
                    <div className="flex items-start gap-3 p-3.5 rounded-xl border border-amber-200 dark:border-amber-800/40 bg-amber-50/50 dark:bg-amber-900/5">
                      <Info className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                      <p className="text-xs text-amber-700 dark:text-amber-400 leading-relaxed">
                        <span style={{ fontWeight: 600 }}>AI-Generated Report:</span> Review and approve before dispensing. AI suggestions are not a substitute for clinical judgment.
                      </p>
                    </div>

                    {/* Action bar */}
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-green-500" />
                        <span className="text-xs text-green-700 dark:text-green-400" style={{ fontWeight: 600 }}>Report Generated</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button variant="outline" size="sm" className="text-xs h-7 gap-1.5" onClick={generateAiReport}>
                          <RefreshCw className="w-3 h-3" /> Regenerate
                        </Button>
                        <Button variant="outline" size="sm" className="text-xs h-7 gap-1.5" onClick={handlePrint}>
                          <Printer className="w-3 h-3" /> Print
                        </Button>
                        <Button variant="outline" size="sm" className="text-xs h-7 gap-1.5" onClick={handleSendToPatient}>
                          <Send className="w-3 h-3" /> Send
                        </Button>
                      </div>
                    </div>

                    {/* ── Row 1: Allergies + Symptoms side by side ── */}
                    <div className="grid lg:grid-cols-2 gap-3">
                      {/* Allergies */}
                      <div className="border border-gray-200 dark:border-zinc-800 rounded-xl overflow-hidden">
                        <button onClick={() => toggleReportSection("allergies")} className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-gray-50/50 dark:hover:bg-zinc-900/30 transition-colors">
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ backgroundColor: "#ef444415" }}>
                              <AlertTriangle className="w-3.5 h-3.5 text-red-500" />
                            </div>
                            <div className="text-left">
                              <span className="text-sm text-gray-900 dark:text-white block" style={{ fontWeight: 600 }}>Allergies</span>
                              <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{displayAiReportData.allergiesIdentified.length} found</span>
                            </div>
                          </div>
                          {aiReportSections.allergies ? <ChevronUp className="w-3.5 h-3.5 text-gray-400" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-400" />}
                        </button>
                        {aiReportSections.allergies && (
                          <div className="px-4 pb-3 border-t border-gray-100 dark:border-zinc-800/50 space-y-1.5 pt-2.5">
                            {displayAiReportData.allergiesIdentified.map((a, i) => (
                              <div key={i} className={`flex items-center justify-between gap-2 p-2.5 rounded-lg ${a.severity === "High" ? "bg-red-50/60 dark:bg-red-900/10" : "bg-gray-50 dark:bg-zinc-900/50"}`}>
                                <div className="flex items-center gap-2 min-w-0">
                                  <AlertTriangle className={`w-3.5 h-3.5 shrink-0 ${a.severity === "High" ? "text-red-500" : "text-amber-500"}`} />
                                  <div className="min-w-0">
                                    <span className="text-sm text-gray-900 dark:text-white block truncate" style={{ fontWeight: 500 }}>{a.name}</span>
                                    <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{a.source}</span>
                                  </div>
                                </div>
                                <Badge className="text-[0.625rem] border-0 px-1.5 py-0.5 shrink-0" style={{ backgroundColor: a.severity === "High" ? "#fee2e2" : a.severity === "Moderate" ? "#fef3c7" : "#dbeafe", color: a.severity === "High" ? "#dc2626" : a.severity === "Moderate" ? "#d97706" : "#2563eb", fontWeight: 600 }}>{a.severity}</Badge>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Symptoms */}
                      <div className="border border-gray-200 dark:border-zinc-800 rounded-xl overflow-hidden">
                        <button onClick={() => toggleReportSection("symptoms")} className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-gray-50/50 dark:hover:bg-zinc-900/30 transition-colors">
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ backgroundColor: "#8b5cf615" }}>
                              <Activity className="w-3.5 h-3.5 text-purple-500" />
                            </div>
                            <div className="text-left">
                              <span className="text-sm text-gray-900 dark:text-white block" style={{ fontWeight: 600 }}>Symptoms</span>
                              <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{displayAiReportData.symptomsDetected.length} detected</span>
                            </div>
                          </div>
                          {aiReportSections.symptoms ? <ChevronUp className="w-3.5 h-3.5 text-gray-400" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-400" />}
                        </button>
                        {aiReportSections.symptoms && (
                          <div className="px-4 pb-3 border-t border-gray-100 dark:border-zinc-800/50 space-y-1.5 pt-2.5">
                            {displayAiReportData.symptomsDetected.map((s, i) => (
                              <div key={i} className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900/50">
                                <div className="min-w-0">
                                  <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{s.symptom}</p>
                                  <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-0.5">{s.duration} · {s.relatedTo}</p>
                                </div>
                                <Badge className="text-[0.625rem] border-0 px-1.5 py-0.5 shrink-0" style={{ backgroundColor: s.severity === "Moderate" ? "#fef3c7" : "#dcfce7", color: s.severity === "Moderate" ? "#d97706" : "#16a34a", fontWeight: 600 }}>{s.severity}</Badge>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* ── Row 2: Diagnosis (full width) ── */}
                    <div className="border border-gray-200 dark:border-zinc-800 rounded-xl overflow-hidden">
                      <button onClick={() => toggleReportSection("vitals")} className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-gray-50/50 dark:hover:bg-zinc-900/30 transition-colors">
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ backgroundColor: "color-mix(in srgb, var(--brand-primary) 8%, transparent)" }}>
                            <ClipboardList className="w-3.5 h-3.5" style={{ color: "var(--brand-primary)" }} />
                          </div>
                          <div className="text-left">
                            <span className="text-sm text-gray-900 dark:text-white block" style={{ fontWeight: 600 }}>Diagnosis</span>
                            <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{displayAiReportData.diagnosisSummary.length} identified</span>
                          </div>
                        </div>
                        {aiReportSections.vitals ? <ChevronUp className="w-3.5 h-3.5 text-gray-400" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-400" />}
                      </button>
                      {aiReportSections.vitals && (
                        <div className="px-4 pb-3 border-t border-gray-100 dark:border-zinc-800/50 pt-2.5">
                          <div className="space-y-1.5">
                            {displayAiReportData.diagnosisSummary.map((d, i) => (
                              <div key={i} className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900/50 border border-gray-100 dark:border-zinc-800">
                                <div className="flex items-center gap-2 min-w-0">
                                  <Badge variant="outline" className={`text-[0.625rem] shrink-0 px-1.5 py-0 ${d.type === "Primary" ? "bg-blue-50 dark:bg-blue-900/10 text-blue-600 border-blue-200 dark:border-blue-800" : "bg-gray-50 dark:bg-zinc-900 text-gray-500 border-gray-200 dark:border-zinc-700"}`}>{d.type}</Badge>
                                  <span className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{d.name}</span>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  {d.code !== "\u2014" && <span className="text-[0.625rem] text-gray-400">{d.code}</span>}
                                  <div className="w-12 h-1 bg-gray-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                                    <div className="h-full rounded-full" style={{ width: `${d.confidence}%`, backgroundColor: d.confidence >= 85 ? "#10b981" : d.confidence >= 60 ? "#f59e0b" : "#ef4444" }} />
                                  </div>
                                  <span className="text-[0.625rem] text-gray-500 min-w-[28px] text-right tabular-nums" style={{ fontWeight: 600 }}>{d.confidence}%</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* ── Row 3: Medications (full width) ── */}
                    <div className="border border-gray-200 dark:border-zinc-800 rounded-xl overflow-hidden">
                      <button onClick={() => toggleReportSection("medications")} className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-gray-50/50 dark:hover:bg-zinc-900/30 transition-colors">
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ backgroundColor: "#10b98115" }}>
                            <Pill className="w-3.5 h-3.5 text-emerald-500" />
                          </div>
                          <div className="text-left">
                            <span className="text-sm text-gray-900 dark:text-white block" style={{ fontWeight: 600 }}>Medications</span>
                            <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{displayAiReportData.medications.length} prescribed</span>
                          </div>
                        </div>
                        {aiReportSections.medications ? <ChevronUp className="w-3.5 h-3.5 text-gray-400" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-400" />}
                      </button>
                      {aiReportSections.medications && (
                        <div className="px-4 pb-3 border-t border-gray-100 dark:border-zinc-800/50 space-y-2 pt-2.5">
                          {displayAiReportData.medications.map((m, i) => (
                            <div key={i} className="p-3 rounded-lg border border-gray-100 dark:border-zinc-800 bg-white dark:bg-zinc-950">
                              <div className="flex items-center gap-2 mb-1.5">
                                <div className="w-6 h-6 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: "#10b98115" }}>
                                  <span className="text-[0.625rem]" style={{ color: "#10b981", fontWeight: 700 }}>{i + 1}</span>
                                </div>
                                <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{m.name}</span>
                                <Badge variant="outline" className="text-[0.625rem] px-1.5 py-0 ml-auto">{m.route}</Badge>
                              </div>
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 ml-8 text-xs">
                                <div><span className="text-gray-400">Dosage:</span> <span className="text-gray-700 dark:text-zinc-300" style={{ fontWeight: 500 }}>{m.dosage}</span></div>
                                <div><span className="text-gray-400">Freq:</span> <span className="text-gray-700 dark:text-zinc-300" style={{ fontWeight: 500 }}>{m.frequency}</span></div>
                                <div><span className="text-gray-400">Duration:</span> <span className="text-gray-700 dark:text-zinc-300" style={{ fontWeight: 500 }}>{m.duration}</span></div>
                                <div><span className="text-gray-400">Timing:</span> <span className="text-gray-700 dark:text-zinc-300" style={{ fontWeight: 500 }}>{m.timing}</span></div>
                              </div>
                              {(m.warnings ?? []).length > 0 && (
                                <div className="mt-1.5 ml-8 flex flex-wrap gap-1">
                                  {(m.warnings ?? []).map((w, wi) => (
                                    <span key={wi} className="inline-flex items-center gap-1 text-[0.625rem] px-1.5 py-0.5 rounded-full" style={{ backgroundColor: "#fef3c7", color: "#92400e", fontWeight: 500 }}>
                                      <AlertTriangle className="w-2.5 h-2.5" /> {w}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                  </div>
                )}
              </div>
            )}

            {/* ── CLINICAL SAFETY ALERTS ── */}
            {activeAlerts.length > 0 && (
              <div className={`border rounded-lg overflow-hidden ${
                criticalCount > 0
                  ? "border-red-300 dark:border-red-800/60 bg-red-50/50 dark:bg-red-950/20"
                  : warningCount > 0
                    ? "border-amber-300 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/20"
                    : "border-blue-200 dark:border-blue-800/50 bg-blue-50/30 dark:bg-blue-950/10"
              }`}>
                {/* Alert Header */}
                <button
                  onClick={() => setAlertsExpanded(!alertsExpanded)}
                  className={`w-full flex items-center gap-2 px-4 py-2.5 transition-colors ${
                    criticalCount > 0
                      ? "bg-red-100/80 dark:bg-red-900/20"
                      : warningCount > 0
                        ? "bg-amber-100/80 dark:bg-amber-900/20"
                        : "bg-blue-100/60 dark:bg-blue-900/15"
                  }`}
                >
                  <ShieldAlert className={`w-4 h-4 shrink-0 ${
                    criticalCount > 0 ? "text-red-600 dark:text-red-400" : warningCount > 0 ? "text-amber-600 dark:text-amber-400" : "text-blue-600 dark:text-blue-400"
                  }`} />
                  <span className={`text-xs ${
                    criticalCount > 0 ? "text-red-800 dark:text-red-300" : warningCount > 0 ? "text-amber-800 dark:text-amber-300" : "text-blue-800 dark:text-blue-300"
                  }`} style={{ fontWeight: 600 }}>
                    Clinical Safety Alerts ({activeAlerts.length})
                  </span>
                  <div className="flex items-center gap-1.5 ml-2">
                    {criticalCount > 0 && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[0.5625rem] bg-red-600 text-white" style={{ fontWeight: 700 }}>
                        <XCircle className="w-2.5 h-2.5" /> {criticalCount} Critical
                      </span>
                    )}
                    {warningCount > 0 && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[0.5625rem] bg-amber-500 text-white" style={{ fontWeight: 700 }}>
                        <AlertTriangle className="w-2.5 h-2.5" /> {warningCount} Warning
                      </span>
                    )}
                    {infoCount > 0 && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[0.5625rem] bg-blue-500 text-white" style={{ fontWeight: 700 }}>
                        <Info className="w-2.5 h-2.5" /> {infoCount} Info
                      </span>
                    )}
                  </div>
                  <span className="ml-auto">
                    {alertsExpanded ? <ChevronUp className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500" />}
                  </span>
                </button>

                {/* Alert Items */}
                {alertsExpanded && (
                  <div className="divide-y divide-gray-100 dark:divide-zinc-800/50">
                    {activeAlerts.map((alert) => {
                      const severityConfig = {
                        critical: {
                          icon: XCircle,
                          iconColor: "text-red-600 dark:text-red-400",
                          bg: "bg-red-50 dark:bg-red-950/30",
                          border: "border-l-red-500",
                          badge: "bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300",
                          typeBadge: "bg-red-600 text-white",
                        },
                        warning: {
                          icon: AlertTriangle,
                          iconColor: "text-amber-500 dark:text-amber-400",
                          bg: "bg-amber-50/50 dark:bg-amber-950/20",
                          border: "border-l-amber-500",
                          badge: "bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300",
                          typeBadge: "bg-amber-500 text-white",
                        },
                        info: {
                          icon: Info,
                          iconColor: "text-blue-500 dark:text-blue-400",
                          bg: "bg-blue-50/30 dark:bg-blue-950/10",
                          border: "border-l-blue-400",
                          badge: "bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300",
                          typeBadge: "bg-blue-500 text-white",
                        },
                      }[alert.severity] || { icon: Info, iconColor: "text-blue-500", bg: "", border: "border-l-blue-400", badge: "", typeBadge: "bg-blue-500 text-white" };
                      const SevIcon = severityConfig.icon;
                      const typeLabels: Record<string, string> = {
                        interaction: "Drug Interaction",
                        allergy: "Allergy Conflict",
                        duplicate: "Duplicate Therapy",
                        contraindication: "Contraindication",
                      };

                      return (
                        <div key={alert.id} className={`flex items-start gap-3 px-4 py-3 border-l-[3px] ${severityConfig.border} ${severityConfig.bg}`}>
                          <SevIcon className={`w-4 h-4 shrink-0 mt-0.5 ${severityConfig.iconColor}`} />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap mb-1">
                              <span className={`text-[0.5rem] px-1.5 py-0.5 rounded-full uppercase tracking-wider ${severityConfig.typeBadge}`} style={{ fontWeight: 700 }}>
                                {typeLabels[alert.type]}
                              </span>
                              <span className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{alert.title}</span>
                            </div>
                            <p className="text-[0.6875rem] text-gray-600 dark:text-zinc-400 mb-1.5">{alert.description}</p>
                            <div className="flex items-start gap-1.5">
                              <span className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 shrink-0 mt-px" style={{ fontWeight: 600 }}>Rx:</span>
                              <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 italic">{alert.recommendation}</p>
                            </div>
                          </div>
                          <button
                            onClick={() => dismissAlert(alert.id)}
                            className="shrink-0 mt-0.5 w-6 h-6 rounded flex items-center justify-center text-gray-300 hover:text-gray-500 dark:text-zinc-600 dark:hover:text-zinc-400 hover:bg-white/50 dark:hover:bg-zinc-800/50 transition-colors"
                            title="Acknowledge & dismiss"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Dismissed count */}
                {dismissedAlerts.size > 0 && (
                  <div className="px-4 py-1.5 bg-gray-50/50 dark:bg-zinc-900/30 flex items-center justify-between">
                    <span className="text-[0.5625rem] text-gray-400 dark:text-zinc-500">
                      {dismissedAlerts.size} alert{dismissedAlerts.size > 1 ? "s" : ""} acknowledged
                    </span>
                    <button
                      onClick={() => setDismissedAlerts(new Set())}
                      className="text-[0.5625rem] text-gray-400 hover:text-gray-600 dark:text-zinc-500 dark:hover:text-zinc-300 transition-colors"
                      style={{ fontWeight: 500 }}
                    >
                      Show all
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* ── MEDICATIONS LIST (shared across all modes) ── */}
            {items.length > 0 && (
              <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950">
                <div className="px-4 py-2.5 border-b border-gray-100 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/50 flex items-center justify-between rounded-t-lg">
                  <span className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                    Prescription — {items.length} medication{items.length > 1 ? "s" : ""}
                  </span>
                  <button onClick={() => setItems([])} className="text-[0.625rem] text-red-500 hover:text-red-600" style={{ fontWeight: 500 }}>Clear all</button>
                </div>
                <div className="divide-y divide-gray-100 dark:divide-zinc-800">
                  {items.map((rx, idx) => (
                    <div key={rx.id} className={`group px-4 py-3 transition-colors ${inlineEditId === rx.id ? "bg-blue-50/50 dark:bg-blue-950/30" : editingItemId === rx.id ? "bg-blue-50/50 dark:bg-blue-900/10" : "hover:bg-gray-50 dark:hover:bg-zinc-900/50"}`}>
                      {inlineEditId === rx.id ? (
                        /* ── Inline Edit Mode with Auto-suggestions ── */
                        <div className="space-y-2.5">
                          <div className="flex items-center gap-2">
                            <span className="w-6 h-6 rounded-full flex items-center justify-center text-[0.6875rem] text-white shrink-0" style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}>{idx + 1}</span>
                            <span className="text-[0.625rem] text-[var(--brand-primary)] uppercase tracking-wider" style={{ fontWeight: 600 }}>Editing Medication</span>
                            <div className="ml-auto flex items-center gap-1.5">
                              <button onClick={cancelInlineEdit} className="px-2.5 py-1 rounded text-[0.6875rem] text-gray-500 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors" style={{ fontWeight: 500 }}>Cancel</button>
                              <button onClick={saveInlineEdit} className="px-2.5 py-1 rounded text-[0.6875rem] text-white transition-colors flex items-center gap-1" style={{ backgroundColor: "var(--brand-primary)", fontWeight: 500 }}>
                                <Check className="w-3 h-3" /> Save
                              </button>
                            </div>
                          </div>

                          {/* Smart Input Bar — Full context-aware autocomplete */}
                          <div className="pl-8">
                            <div className="rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900">
                              {/* Smart header */}
                              <div className="flex items-center gap-2 px-3 py-1.5 border-b border-gray-100 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/50 rounded-t-lg">
                                <Sparkles className="w-3 h-3 text-gray-400 dark:text-zinc-500" />
                                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500" style={{ fontWeight: 500 }}>
                                  Type naturally — suggestions adapt as you type
                                </span>
                                {inlineSmartCtx.context !== "medication" && inlineSmartCtx.context !== "freetext" && (
                                  <span className="ml-auto text-[0.5625rem] px-1.5 py-0.5 rounded bg-gray-100 dark:bg-zinc-800 text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
                                    {inlineSmartCtx.context === "instructions" && !inlineSmartText.includes(" - ") ? "Optional" : "Next"}: {inlineContextLabel}
                                  </span>
                                )}
                              </div>
                              {/* Input with ghost text */}
                              <div className="px-3 py-2.5">
                                <div className="flex items-center gap-2.5">
                                  <span className="text-lg shrink-0 text-gray-400 dark:text-zinc-500" style={{ fontWeight: 700, fontFamily: "serif" }}>℞</span>
                                  <div className="relative flex-1 min-w-0">
                                    <input
                                      ref={inlineSmartRef}
                                      value={inlineSmartText}
                                      onChange={(e) => { setInlineSmartText(e.target.value); setInlineSmartChipIdx(0); }}
                                      onKeyDown={inlineHandleSmartKeyDown}
                                      placeholder="e.g. Para → Tab → 650mg → Tab → 1-0-1 → Tab → 5 days → Enter"
                                      className="w-full bg-transparent text-sm text-gray-900 dark:text-white placeholder:text-gray-300 dark:placeholder:text-zinc-600 outline-none relative z-10"
                                      autoFocus
                                    />
                                    {inlineGhostText && (
                                      <span className="absolute left-0 top-1/2 -translate-y-1/2 text-sm text-gray-300 dark:text-zinc-600 pointer-events-none whitespace-nowrap z-0">
                                        <span className="invisible">{inlineSmartText}</span>
                                        <span>{inlineGhostText}</span>
                                      </span>
                                    )}
                                  </div>
                                  {inlineSmartText.trim() && (
                                    <>
                                      <button onClick={() => { setInlineSmartText(""); setInlineSmartChipIdx(0); inlineSmartRef.current?.focus(); }} className="shrink-0 flex items-center justify-center w-6 h-6 rounded-full text-gray-400 dark:text-zinc-500 hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors">
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                      <button onClick={applyInlineSmart} className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-md text-[0.6875rem] text-white transition-colors" style={{ backgroundColor: "var(--brand-primary)", fontWeight: 500 }}>
                                        <CornerDownLeft className="w-3 h-3" /> Apply
                                      </button>
                                    </>
                                  )}
                                </div>

                                {/* Suggestion chips */}
                                {inlineSmartChips.length > 0 && (
                                  <div className="mt-2.5 pt-2 border-t border-gray-100 dark:border-zinc-800">
                                    <div className="flex items-center gap-1.5 mb-1.5">
                                      <span className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>{inlineContextLabel}</span>
                                      <span className="text-[0.5625rem] text-gray-300 dark:text-zinc-600">— Tab to accept, ↑↓ to navigate</span>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                      {inlineSmartChips.map((chip, chipIdx) => {
                                        const isSelected = chipIdx === inlineSmartChipIdx;
                                        return (
                                          <button
                                            key={chip}
                                            onMouseDown={(e) => { e.preventDefault(); inlineAcceptChip(chip); }}
                                            className={`px-2 py-0.5 rounded-md text-[0.6875rem] transition-all border ${
                                              isSelected
                                                ? "border-gray-400 dark:border-zinc-500 bg-gray-100 dark:bg-zinc-800 text-gray-900 dark:text-white shadow-sm"
                                                : "border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-600 dark:text-zinc-300 hover:border-gray-300 dark:hover:border-zinc-600"
                                            }`}
                                            style={{ fontWeight: isSelected ? 600 : 400 }}
                                          >
                                            {chip}
                                            {inlineSmartCtx.context === "frequency" && freqMap[chip] && (
                                              <span className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 ml-1">({freqMap[chip]})</span>
                                            )}
                                            {inlineSmartCtx.context === "medication" && (() => {
                                              const med = medicationDB.find((m) => m.name === chip);
                                              const stockTag = med?.status === "Out of Stock"
                                                ? " · Out of Stock"
                                                : med?.status === "Low Stock"
                                                  ? " · Low Stock"
                                                  : "";
                                              return med ? <span className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 ml-1">{med.type} · {med.strengths[0]}{stockTag}</span> : null;
                                            })()}
                                            {isSelected && <span className="text-[0.5625rem] ml-1 opacity-60">Tab↵</span>}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                              </div>
                              {/* Keyboard hints */}
                              <div className="px-3 py-1.5 border-t border-gray-100 dark:border-zinc-800 bg-gray-50/50 dark:bg-zinc-900/30 rounded-b-lg flex items-center gap-3 text-[0.5rem] text-gray-400 dark:text-zinc-500 flex-wrap">
                                <span><kbd className="px-1 py-0.5 rounded bg-gray-200 dark:bg-zinc-700 text-gray-600 dark:text-zinc-300" style={{ fontWeight: 600 }}>Tab</kbd> Accept</span>
                                <span><kbd className="px-1 py-0.5 rounded bg-gray-200 dark:bg-zinc-700 text-gray-600 dark:text-zinc-300" style={{ fontWeight: 600 }}>↑↓</kbd> Navigate</span>
                                <span><kbd className="px-1 py-0.5 rounded bg-gray-200 dark:bg-zinc-700 text-gray-600 dark:text-zinc-300" style={{ fontWeight: 600 }}>Enter</kbd> Apply to fields</span>
                              </div>
                            </div>
                          </div>

                          {/* Field Grid Row 1: Medication, Type, Dosage */}
                          <div className="grid grid-cols-[1fr_auto_1fr] gap-2 pl-8">
                            <div className="relative">
                              <label className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-0.5 block" style={{ fontWeight: 600 }}>Medication</label>
                              <input
                                value={inlineMedSearch}
                                onChange={(e) => {
                                  setInlineMedSearch(e.target.value);
                                  setInlineEditData((p) => ({ ...p, medication: e.target.value }));
                                }}
                                onFocus={() => setInlineMedFocused(true)}
                                onBlur={() => setTimeout(() => setInlineMedFocused(false), 200)}
                                className="w-full text-sm px-2.5 py-1.5 rounded border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)]"
                                onKeyDown={(e) => { if (e.key === "Escape") cancelInlineEdit(); }}
                              />
                              {/* Medication suggestions dropdown */}
                              {inlineMedFocused && inlineMedSuggestions.length > 0 && (
                                <div className="absolute z-50 left-0 right-0 top-full mt-1 bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-lg overflow-hidden max-h-48 overflow-y-auto">
                                  {inlineMedSuggestions.map((med) => (
                                    <button
                                      key={med.name}
                                      onMouseDown={(e) => {
                                        e.preventDefault();
                                        setInlineMedSearch(med.name);
                                        setInlineEditData((p) => ({
                                          ...p,
                                          medication: med.name,
                                          type: med.type,
                                          route: med.route,
                                          dosage: p.dosage || med.strengths[0] || "",
                                          frequency: p.frequency || (freqMap[med.defaultFreq] || med.defaultFreq),
                                        }));
                                        setInlineMedFocused(false);
                                      }}
                                      className="w-full text-left px-3 py-2 hover:bg-gray-50 dark:hover:bg-zinc-800 flex items-center justify-between gap-2 transition-colors"
                                    >
                                      <div>
                                        <span className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{med.name}</span>
                                        <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 ml-1.5">{med.type}</span>
                                      </div>
                                      <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{med.strengths.join(", ")}</span>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                            <div>
                              <label className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-0.5 block" style={{ fontWeight: 600 }}>Type</label>
                              <select
                                value={inlineEditData.type || "Tablet"}
                                onChange={(e) => setInlineEditData((p) => ({ ...p, type: e.target.value }))}
                                className="w-full text-xs px-2 py-1.5 rounded border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[var(--brand-primary)]"
                              >
                                {["Tablet", "Capsule", "Syrup", "Injection", "Cream", "Drops", "Inhaler", "Patch", "Powder", "Gel", "Ointment", "Suspension", "Spray"].map((t) => (
                                  <option key={t} value={t}>{t}</option>
                                ))}
                              </select>
                            </div>
                            <div className="relative">
                              <label className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-0.5 block" style={{ fontWeight: 600 }}>Dosage</label>
                              <input
                                value={inlineEditData.dosage || ""}
                                onChange={(e) => setInlineEditData((p) => ({ ...p, dosage: e.target.value }))}
                                onFocus={() => setInlineDosageFocused(true)}
                                onBlur={() => setTimeout(() => setInlineDosageFocused(false), 200)}
                                className="w-full text-xs px-2.5 py-1.5 rounded border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[var(--brand-primary)]"
                                placeholder="e.g. 500mg"
                                onKeyDown={(e) => { if (e.key === "Escape") cancelInlineEdit(); }}
                              />
                              {/* Dosage/Strength suggestions */}
                              {inlineDosageFocused && inlineResolvedMed && inlineResolvedMed.strengths.length > 0 && (
                                <div className="absolute z-50 left-0 right-0 top-full mt-1 bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-lg overflow-hidden">
                                  {inlineResolvedMed.strengths.map((s) => (
                                    <button
                                      key={s}
                                      onMouseDown={(e) => {
                                        e.preventDefault();
                                        setInlineEditData((p) => ({ ...p, dosage: s }));
                                        setInlineDosageFocused(false);
                                      }}
                                      className={`w-full text-left px-3 py-1.5 hover:bg-gray-50 dark:hover:bg-zinc-800 text-xs transition-colors ${inlineEditData.dosage === s ? "bg-blue-50 dark:bg-blue-900/20 text-[var(--brand-primary)]" : "text-gray-700 dark:text-zinc-300"}`}
                                    >
                                      {s}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Field Grid Row 2: Frequency, Route, Duration, Qty */}
                          <div className="grid grid-cols-4 gap-2 pl-8">
                            <div className="relative">
                              <label className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-0.5 block" style={{ fontWeight: 600 }}>Frequency</label>
                              <input
                                value={inlineEditData.frequency || ""}
                                onChange={(e) => setInlineEditData((p) => ({ ...p, frequency: e.target.value }))}
                                onFocus={() => setInlineFreqFocused(true)}
                                onBlur={() => setTimeout(() => setInlineFreqFocused(false), 200)}
                                className="w-full text-xs px-2.5 py-1.5 rounded border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[var(--brand-primary)]"
                                placeholder="e.g. Twice daily"
                                onKeyDown={(e) => { if (e.key === "Escape") cancelInlineEdit(); }}
                              />
                              {/* Frequency suggestions */}
                              {inlineFreqFocused && inlineFreqSuggestions.length > 0 && (
                                <div className="absolute z-50 left-0 top-full mt-1 min-w-[220px] bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-lg overflow-hidden max-h-48 overflow-y-auto">
                                  {inlineFreqSuggestions.map((f) => (
                                    <button
                                      key={f.code}
                                      onMouseDown={(e) => {
                                        e.preventDefault();
                                        setInlineEditData((p) => ({ ...p, frequency: f.label }));
                                        setInlineFreqFocused(false);
                                      }}
                                      className={`w-full text-left px-3 py-1.5 hover:bg-gray-50 dark:hover:bg-zinc-800 flex items-center gap-2 transition-colors ${inlineEditData.frequency === f.label ? "bg-blue-50 dark:bg-blue-900/20" : ""}`}
                                    >
                                      <span className="text-[0.625rem] text-[var(--brand-primary)] w-10 shrink-0" style={{ fontWeight: 600 }}>{f.code}</span>
                                      <span className="text-xs text-gray-700 dark:text-zinc-300">{f.label}</span>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                            <div>
                              <label className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-0.5 block" style={{ fontWeight: 600 }}>Route</label>
                              <select
                                value={inlineEditData.route || "Oral"}
                                onChange={(e) => setInlineEditData((p) => ({ ...p, route: e.target.value }))}
                                className="w-full text-xs px-2 py-1.5 rounded border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[var(--brand-primary)]"
                              >
                                {["Oral", "IV", "IM", "SC", "Topical", "Sublingual", "Rectal", "Nasal", "Inhalation", "Ophthalmic", "Otic"].map((r) => (
                                  <option key={r} value={r}>{r}</option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-0.5 block" style={{ fontWeight: 600 }}>Duration</label>
                              <input
                                value={inlineEditData.duration || ""}
                                onChange={(e) => setInlineEditData((p) => ({ ...p, duration: e.target.value }))}
                                className="w-full text-xs px-2.5 py-1.5 rounded border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[var(--brand-primary)]"
                                placeholder="e.g. 7 days"
                                onKeyDown={(e) => { if (e.key === "Enter") saveInlineEdit(); if (e.key === "Escape") cancelInlineEdit(); }}
                              />
                            </div>
                            <div>
                              <label className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-0.5 block" style={{ fontWeight: 600 }}>Qty</label>
                              <input
                                value={inlineEditData.quantity || ""}
                                onChange={(e) => setInlineEditData((p) => ({ ...p, quantity: e.target.value }))}
                                className="w-full text-xs px-2.5 py-1.5 rounded border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[var(--brand-primary)]"
                                placeholder="e.g. 14"
                                onKeyDown={(e) => { if (e.key === "Enter") saveInlineEdit(); if (e.key === "Escape") cancelInlineEdit(); }}
                              />
                            </div>
                          </div>

                          {/* Instructions */}
                          <div className="pl-8">
                            <label className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-0.5 block" style={{ fontWeight: 600 }}>Instructions</label>
                            <input
                              value={inlineEditData.instructions || ""}
                              onChange={(e) => setInlineEditData((p) => ({ ...p, instructions: e.target.value }))}
                              className="w-full text-xs px-2.5 py-1.5 rounded border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[var(--brand-primary)]"
                              placeholder="e.g. Take after meals, avoid alcohol"
                              onKeyDown={(e) => { if (e.key === "Enter") saveInlineEdit(); if (e.key === "Escape") cancelInlineEdit(); }}
                            />
                          </div>

                          {/* Quick strength chips when med is resolved */}
                          {inlineResolvedMed && (
                            <div className="pl-8 flex items-center gap-1.5 flex-wrap">
                              <span className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase" style={{ fontWeight: 600 }}>Quick:</span>
                              {inlineResolvedMed.strengths.map((s) => (
                                <button
                                  key={s}
                                  onClick={() => setInlineEditData((p) => ({ ...p, dosage: s }))}
                                  className={`text-[0.625rem] px-2 py-0.5 rounded-full border transition-colors ${inlineEditData.dosage === s ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]" : "border-gray-200 dark:border-zinc-700 text-gray-500 dark:text-zinc-400 hover:border-[var(--brand-primary)]/50 hover:text-[var(--brand-primary)]"}`}
                                  style={{ fontWeight: 500 }}
                                >
                                  {s}
                                </button>
                              ))}
                              <span className="text-[0.5625rem] text-gray-300 dark:text-zinc-600 mx-1">|</span>
                              {Object.entries(freqMap).slice(0, 4).map(([code, label]) => (
                                <button
                                  key={code}
                                  onClick={() => setInlineEditData((p) => ({ ...p, frequency: label }))}
                                  className={`text-[0.625rem] px-2 py-0.5 rounded-full border transition-colors ${inlineEditData.frequency === label ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]" : "border-gray-200 dark:border-zinc-700 text-gray-500 dark:text-zinc-400 hover:border-[var(--brand-primary)]/50 hover:text-[var(--brand-primary)]"}`}
                                  style={{ fontWeight: 500 }}
                                >
                                  {code}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      ) : (
                        /* ── Display Mode ── */
                        <div className="flex items-start gap-3">
                          <span className="w-6 h-6 rounded-full flex items-center justify-center text-[0.6875rem] text-white shrink-0 mt-0.5" style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}>{idx + 1}</span>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{rx.medication}</span>
                              <Badge variant="outline" className="text-[0.5625rem] px-1.5 py-0">{rx.type}</Badge>
                              {rx.dosage && <span className="text-xs text-gray-600 dark:text-zinc-300" style={{ fontWeight: 500 }}>{rx.dosage}</span>}
                              {(() => {
                                const medAlerts = clinicalAlerts.filter((a) => a.medications.some((m) => m.toLowerCase() === rx.medication.toLowerCase()));
                                const hasCritical = medAlerts.some((a) => a.severity === "critical");
                                const hasWarning = medAlerts.some((a) => a.severity === "warning");
                                if (hasCritical) return <span className="inline-flex items-center gap-0.5 text-[0.5rem] px-1 py-0 rounded bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400" style={{ fontWeight: 600 }}><XCircle className="w-2.5 h-2.5" /> Alert</span>;
                                if (hasWarning) return <span className="inline-flex items-center gap-0.5 text-[0.5rem] px-1 py-0 rounded bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400" style={{ fontWeight: 600 }}><AlertTriangle className="w-2.5 h-2.5" /> Warning</span>;
                                return null;
                              })()}
                            </div>
                            <div className="flex items-center gap-2 mt-1 flex-wrap">
                              {rx.frequency && (
                                <span className="inline-flex items-center gap-1 text-[0.6875rem] px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400">
                                  <Clock className="w-2.5 h-2.5" /> {rx.frequency}
                                </span>
                              )}
                              {rx.duration && (
                                <span className="inline-flex items-center gap-1 text-[0.6875rem] px-1.5 py-0.5 rounded bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400">
                                  <Calendar className="w-2.5 h-2.5" /> {rx.duration}
                                </span>
                              )}
                              {rx.route && rx.route !== "Oral" && (
                                <span className="text-[0.6875rem] px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-400">{rx.route}</span>
                              )}
                            </div>
                            {rx.instructions && <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 mt-1 italic">{rx.instructions}</p>}
                          </div>
                          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                            <button onClick={() => startInlineEdit(rx.id)} className="w-7 h-7 rounded flex items-center justify-center text-gray-400 hover:text-[var(--brand-primary)] hover:bg-blue-50 dark:hover:bg-blue-900/10" title="Inline Edit"><PenLine className="w-3.5 h-3.5" /></button>
                            <button onClick={() => editSmartItem(rx.id)} className="w-7 h-7 rounded flex items-center justify-center text-gray-400 hover:text-gray-600 dark:hover:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800" title="Edit in Smart Bar"><FileText className="w-3.5 h-3.5" /></button>
                            <button onClick={() => duplicateItem(rx.id)} className="w-7 h-7 rounded flex items-center justify-center text-gray-400 hover:text-gray-600 dark:hover:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800" title="Duplicate"><Copy className="w-3.5 h-3.5" /></button>
                            <button onClick={() => removeItem(rx.id)} className="w-7 h-7 rounded flex items-center justify-center text-red-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/10" title="Remove"><Trash2 className="w-3.5 h-3.5" /></button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {selectedSessionPatient && prescribeMode !== "history" &&
              (savedPrescriptionStatus === "prescribed" || savedPrescriptionStatus === "dispensed") && (
                <PrescriptionFulfilmentPanel
                  appointmentId={selectedSessionPatient.consultationId}
                  refreshKey={fulfilmentRefreshKey}
                />
              )}

            {/* Empty state */}
            {items.length === 0 && prescribeMode !== "history" && (
              <div className="border-2 border-dashed border-gray-200 dark:border-zinc-700 rounded-lg py-12 flex flex-col items-center justify-center">
                <div className="w-12 h-12 rounded-full bg-gray-100 dark:bg-zinc-800 flex items-center justify-center mb-3">
                  <Pill className="w-5 h-5 text-gray-300 dark:text-zinc-600" />
                </div>
                <p className="text-sm text-gray-400 dark:text-zinc-500" style={{ fontWeight: 500 }}>No medications added yet</p>
                <p className="text-xs text-gray-300 dark:text-zinc-600 mt-1">
                  {prescribeMode === "smart"
                    ? "Type above to start prescribing"
                    : prescribeMode === "manual"
                      ? "Fill the form above to add medications"
                      : "Record a consultation for AI suggestions"}
                </p>
              </div>
            )}

            {prescribeMode === "history" && (
              <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 p-4">
                <p className="text-xs text-gray-700 dark:text-zinc-300" style={{ fontWeight: 600 }}>
                  Viewing patient prescription history and EMR summary.
                </p>
                <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1">
                  Switch to Smart, Manual, or AI tab to create a new prescription.
                </p>
              </div>
            )}

            {/* Additional Notes */}
            <div className={`border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 p-4 ${prescribeMode === "history" ? "hidden" : ""}`}>
              <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Additional Notes</Label>
              <Textarea
                rows={2}
                placeholder="Dietary advice, lifestyle recommendations, follow-up reminders..."
                value={additionalNotes}
                onChange={(e) => setAdditionalNotes(e.target.value)}
              />
            </div>

            {/* ══ Clinical Advisory & Patient Instructions (Manual) ══ */}
            <div className={`border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 ${prescribeMode === "history" ? "hidden" : ""}`}>
              <div className="flex items-center gap-3 p-4 rounded-lg hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors">
                <button
                  onClick={() => setAdvisoryOpen(!advisoryOpen)}
                  className="min-w-0 flex flex-1 items-center justify-between text-left"
                >
                  <div className="flex items-center gap-2">
                    <ClipboardList className="w-4 h-4 text-[var(--brand-primary)]" />
                    <span className="text-xs text-gray-700 dark:text-zinc-300" style={{ fontWeight: 600 }}>Clinical Advisory & Instructions</span>
                    {hasManualAdvisory && <span className="w-2 h-2 rounded-full bg-[var(--brand-primary)]" />}
                  </div>
                  {advisoryOpen ? <ChevronUp className="w-4 h-4 text-gray-400" /> : <ChevronDown className="w-4 h-4 text-gray-400" />}
                </button>
                <div className="flex items-center gap-2 shrink-0">
                  <Switch
                    showStateLabel={false}
                    checked={showCompiledAdvisoryView}
                    onCheckedChange={setShowCompiledAdvisoryView}
                    aria-label="Toggle compiled advisory view"
                    disabled={!hasManualAdvisory}
                  />
                </div>
              </div>
              {advisoryOpen && (
                <div className="px-4 pb-4 space-y-4 border-t border-gray-100 dark:border-zinc-800">
                  {showCompiledAdvisoryView && hasManualAdvisory ? (
                    <div className="pt-3 space-y-4">
                      {(manualAdvisory.dietInclude.length > 0 || manualAdvisory.dietAvoid.length > 0 || manualAdvisory.dietNotes) && (
                        <div className="space-y-3">
                          <div className="flex items-center gap-1.5">
                            <Apple className="w-3.5 h-3.5 text-green-500" />
                            <span className="text-xs text-gray-700 dark:text-zinc-300" style={{ fontWeight: 600 }}>Diet Recommendations</span>
                          </div>
                          <div className="grid grid-cols-1 gap-3">
                            {manualAdvisory.dietInclude.length > 0 && (
                              <div className="rounded-lg border border-gray-100 dark:border-zinc-800 bg-gray-50/60 dark:bg-zinc-900/50 p-3">
                                <p className="text-[0.6875rem] text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>Include</p>
                                <div className="space-y-1">
                                  {manualAdvisory.dietInclude.map((item, i) => (
                                    <div key={i} className="flex items-start gap-1.5 text-xs text-gray-700 dark:text-zinc-300">
                                      <Check className="w-3 h-3 text-green-500 shrink-0 mt-0.5" />
                                      <span>{item}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                            {manualAdvisory.dietAvoid.length > 0 && (
                              <div className="rounded-lg border border-gray-100 dark:border-zinc-800 bg-gray-50/60 dark:bg-zinc-900/50 p-3">
                                <p className="text-[0.6875rem] text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>Avoid</p>
                                <div className="space-y-1">
                                  {manualAdvisory.dietAvoid.map((item, i) => (
                                    <div key={i} className="flex items-start gap-1.5 text-xs text-gray-700 dark:text-zinc-300">
                                      <Ban className="w-3 h-3 text-red-500 shrink-0 mt-0.5" />
                                      <span>{item}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                            {manualAdvisory.dietNotes && (
                              <div className="rounded-lg border border-gray-100 dark:border-zinc-800 bg-gray-50/60 dark:bg-zinc-900/50 p-3">
                                <p className="text-[0.6875rem] text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>Notes</p>
                                <div className="flex items-start gap-1.5 text-xs text-gray-700 dark:text-zinc-300">
                                  <Info className="w-3 h-3 text-blue-500 shrink-0 mt-0.5" />
                                  <span>{manualAdvisory.dietNotes}</span>
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {manualAdvisory.exercises.length > 0 && (
                        <div className="space-y-3 border-t border-gray-100 dark:border-zinc-800 pt-3">
                          <div className="flex items-center gap-1.5">
                            <Dumbbell className="w-3.5 h-3.5 text-blue-500" />
                            <span className="text-xs text-gray-700 dark:text-zinc-300" style={{ fontWeight: 600 }}>Exercise Recommendations</span>
                          </div>
                          <div className="space-y-2">
                            {manualAdvisory.exercises.map((exercise, i) => (
                              <div key={i} className="rounded-lg border border-gray-100 dark:border-zinc-800 bg-gray-50/60 dark:bg-zinc-900/50 p-3">
                                <p className="text-[0.6875rem] text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{exercise.activity || "Exercise"}</p>
                                {exercise.detail && <p className="text-xs text-gray-600 dark:text-zinc-300 mt-1">{exercise.detail}</p>}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {(manualAdvisory.followUpDate || manualAdvisory.followUpTests.length > 0 || manualAdvisory.followUpMonitoring.length > 0) && (
                        <div className="space-y-3 border-t border-gray-100 dark:border-zinc-800 pt-3">
                          <div className="flex items-center gap-1.5">
                            <CalendarClock className="w-3.5 h-3.5 text-purple-500" />
                            <span className="text-xs text-gray-700 dark:text-zinc-300" style={{ fontWeight: 600 }}>Follow-up Instructions</span>
                          </div>
                          <div className="grid grid-cols-1 gap-3">
                            {manualAdvisory.followUpDate && (
                              <div className="rounded-lg border border-gray-100 dark:border-zinc-800 bg-gray-50/60 dark:bg-zinc-900/50 p-3">
                                <p className="text-[0.6875rem] text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>Next Visit</p>
                                <p className="text-xs text-gray-700 dark:text-zinc-300">{manualAdvisory.followUpDate}</p>
                              </div>
                            )}
                            {manualAdvisory.followUpTests.length > 0 && (
                              <div className="rounded-lg border border-gray-100 dark:border-zinc-800 bg-gray-50/60 dark:bg-zinc-900/50 p-3">
                                <p className="text-[0.6875rem] text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>Tests Required</p>
                                <div className="space-y-1">
                                  {manualAdvisory.followUpTests.map((test, i) => (
                                    <div key={i} className="flex items-start gap-1.5 text-xs text-gray-700 dark:text-zinc-300">
                                      <ClipboardList className="w-3 h-3 text-blue-500 shrink-0 mt-0.5" />
                                      <span>{test}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                            {manualAdvisory.followUpMonitoring.length > 0 && (
                              <div className="rounded-lg border border-gray-100 dark:border-zinc-800 bg-gray-50/60 dark:bg-zinc-900/50 p-3">
                                <p className="text-[0.6875rem] text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>Monitoring</p>
                                <div className="space-y-1">
                                  {manualAdvisory.followUpMonitoring.map((item, i) => (
                                    <div key={i} className="flex items-start gap-1.5 text-xs text-gray-700 dark:text-zinc-300">
                                      <Clock className="w-3 h-3 text-blue-500 shrink-0 mt-0.5" />
                                      <span>{item}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {(manualAdvisory.precautions.length > 0 || manualAdvisory.redFlags.length > 0) && (
                        <div className="space-y-3 border-t border-gray-100 dark:border-zinc-800 pt-3">
                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                            {manualAdvisory.precautions.length > 0 && (
                              <div className="rounded-lg border border-gray-100 dark:border-zinc-800 bg-gray-50/60 dark:bg-zinc-900/50 p-3">
                                <div className="flex items-center gap-1.5 mb-2">
                                  <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
                                  <span className="text-[0.6875rem] text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Precautions</span>
                                </div>
                                <div className="space-y-1">
                                  {manualAdvisory.precautions.map((item, i) => (
                                    <div key={i} className="flex items-start gap-1.5 text-xs text-gray-700 dark:text-zinc-300">
                                      <ShieldAlert className="w-3 h-3 text-amber-500 shrink-0 mt-0.5" />
                                      <span>{item}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                            {manualAdvisory.redFlags.length > 0 && (
                              <div className="rounded-lg border border-gray-100 dark:border-zinc-800 bg-gray-50/60 dark:bg-zinc-900/50 p-3">
                                <div className="flex items-center gap-1.5 mb-2">
                                  <AlertTriangle className="w-3.5 h-3.5 text-red-500" />
                                  <span className="text-[0.6875rem] text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>When to Seek Emergency Care</span>
                                </div>
                                <div className="space-y-1">
                                  {manualAdvisory.redFlags.map((item, i) => (
                                    <div key={i} className="flex items-start gap-1.5 text-xs text-gray-700 dark:text-zinc-300">
                                      <AlertTriangle className="w-3 h-3 text-red-500 shrink-0 mt-0.5" />
                                      <span>{item}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                  {/* ── Diet Recommendations ── */}
                  <div className="pt-3 space-y-3">
                    <div className="flex items-center gap-1.5">
                      <Apple className="w-3.5 h-3.5 text-green-500" />
                      <span className="text-xs text-gray-700 dark:text-zinc-300" style={{ fontWeight: 600 }}>Diet Recommendations</span>
                    </div>
                    {/* Include */}
                    <div>
                      <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Include</Label>
                      <div className="flex flex-wrap gap-1.5 mb-1.5">
                        {manualAdvisory.dietInclude.map((item, i) => (
                          <span key={i} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.625rem] bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 border border-green-200 dark:border-green-800">
                            <span className="text-green-500">+</span>{item}
                            <button onClick={() => setManualAdvisory(p => ({ ...p, dietInclude: p.dietInclude.filter((_, ii) => ii !== i) }))} className="ml-0.5 hover:text-red-500"><X className="w-3 h-3" /></button>
                          </span>
                        ))}
                      </div>
                      <Input
                        placeholder="Type item & press Enter (e.g., Fresh fruits & vegetables)"
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && (e.target as HTMLInputElement).value.trim()) {
                            e.preventDefault();
                            setManualAdvisory(p => ({ ...p, dietInclude: [...p.dietInclude, (e.target as HTMLInputElement).value.trim()] }));
                            (e.target as HTMLInputElement).value = "";
                          }
                        }}
                      />
                    </div>
                    {/* Avoid */}
                    <div>
                      <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Avoid</Label>
                      <div className="flex flex-wrap gap-1.5 mb-1.5">
                        {manualAdvisory.dietAvoid.map((item, i) => (
                          <span key={i} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.625rem] bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800">
                            <span className="text-red-400">−</span>{item}
                            <button onClick={() => setManualAdvisory(p => ({ ...p, dietAvoid: p.dietAvoid.filter((_, ii) => ii !== i) }))} className="ml-0.5 hover:text-red-500"><X className="w-3 h-3" /></button>
                          </span>
                        ))}
                      </div>
                      <Input
                        placeholder="Type item & press Enter (e.g., Fried foods)"
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && (e.target as HTMLInputElement).value.trim()) {
                            e.preventDefault();
                            setManualAdvisory(p => ({ ...p, dietAvoid: [...p.dietAvoid, (e.target as HTMLInputElement).value.trim()] }));
                            (e.target as HTMLInputElement).value = "";
                          }
                        }}
                      />
                    </div>
                    {/* Diet Notes */}
                    <div>
                      <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Notes</Label>
                      <Input
                        placeholder="e.g., Low glycemic index diet. Small frequent meals."
                        value={manualAdvisory.dietNotes}
                        onChange={(e) => setManualAdvisory(p => ({ ...p, dietNotes: e.target.value }))}
                      />
                    </div>
                  </div>

                  {/* ── Exercise Recommendations ── */}
                  <div className="space-y-3 border-t border-gray-100 dark:border-zinc-800 pt-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <Dumbbell className="w-3.5 h-3.5 text-blue-500" />
                        <span className="text-xs text-gray-700 dark:text-zinc-300" style={{ fontWeight: 600 }}>Exercise Recommendations</span>
                      </div>
                      <button
                        onClick={() => setManualAdvisory(p => ({ ...p, exercises: [...p.exercises, { activity: "", detail: "" }] }))}
                        className="text-[0.625rem] flex items-center gap-0.5 hover:underline" style={{ color: "var(--brand-primary)", fontWeight: 600 }}
                      ><Plus className="w-3 h-3" />Add</button>
                    </div>
                    {manualAdvisory.exercises.length === 0 && (
                      <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 italic">No exercises added. Click "Add" to add exercise recommendations.</p>
                    )}
                    {manualAdvisory.exercises.map((ex, i) => (
                      <div key={i} className="flex gap-2 items-start">
                        <div className="flex-1 grid grid-cols-2 gap-3">
                          <Input
                            placeholder="Activity (e.g., Brisk Walking)"
                            value={ex.activity}
                            onChange={(e) => setManualAdvisory(p => ({ ...p, exercises: p.exercises.map((x, ii) => ii === i ? { ...x, activity: e.target.value } : x) }))}
                          />
                          <Input
                            placeholder="Detail (e.g., Daily, 30 min, Moderate)"
                            value={ex.detail}
                            onChange={(e) => setManualAdvisory(p => ({ ...p, exercises: p.exercises.map((x, ii) => ii === i ? { ...x, detail: e.target.value } : x) }))}
                          />
                        </div>
                        <button onClick={() => setManualAdvisory(p => ({ ...p, exercises: p.exercises.filter((_, ii) => ii !== i) }))} className="text-gray-400 dark:text-zinc-500 hover:text-red-500 dark:hover:text-red-400 mt-2"><X className="w-3.5 h-3.5" /></button>
                      </div>
                    ))}
                  </div>

                  {/* ── Follow-up Instructions ── */}
                  <div className="space-y-3 border-t border-gray-100 dark:border-zinc-800 pt-3">
                    <div className="flex items-center gap-1.5">
                      <CalendarClock className="w-3.5 h-3.5 text-purple-500" />
                      <span className="text-xs text-gray-700 dark:text-zinc-300" style={{ fontWeight: 600 }}>Follow-up Instructions</span>
                    </div>
                    <div className="grid grid-cols-1 gap-3">
                      <div>
                        <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Next Visit</Label>
                        <Input
                          placeholder="e.g., 2 weeks from today"
                          value={manualAdvisory.followUpDate}
                          onChange={(e) => setManualAdvisory(p => ({ ...p, followUpDate: e.target.value }))}
                        />
                      </div>
                      <div>
                        <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Tests Required</Label>
                        <div className="flex flex-wrap gap-1.5 mb-1.5">
                          {manualAdvisory.followUpTests.map((t, i) => (
                            <span key={i} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.625rem] bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-400 border border-purple-200 dark:border-purple-800">
                              {t}
                              <button onClick={() => setManualAdvisory(p => ({ ...p, followUpTests: p.followUpTests.filter((_, ii) => ii !== i) }))} className="ml-0.5 hover:text-red-500"><X className="w-3 h-3" /></button>
                            </span>
                          ))}
                        </div>
                        <Input
                          placeholder="Type test & press Enter (e.g., CBC, Lipid Profile)"
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && (e.target as HTMLInputElement).value.trim()) {
                              e.preventDefault();
                              setManualAdvisory(p => ({ ...p, followUpTests: [...p.followUpTests, (e.target as HTMLInputElement).value.trim()] }));
                              (e.target as HTMLInputElement).value = "";
                            }
                          }}
                        />
                      </div>
                      <div>
                        <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Monitoring</Label>
                        <div className="flex flex-wrap gap-1.5 mb-1.5">
                          {manualAdvisory.followUpMonitoring.map((m, i) => (
                            <span key={i} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.625rem] bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800">
                              {m}
                              <button onClick={() => setManualAdvisory(p => ({ ...p, followUpMonitoring: p.followUpMonitoring.filter((_, ii) => ii !== i) }))} className="ml-0.5 hover:text-red-500"><X className="w-3 h-3" /></button>
                            </span>
                          ))}
                        </div>
                        <Input
                          placeholder="Type item & press Enter (e.g., Track BP daily)"
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && (e.target as HTMLInputElement).value.trim()) {
                              e.preventDefault();
                              setManualAdvisory(p => ({ ...p, followUpMonitoring: [...p.followUpMonitoring, (e.target as HTMLInputElement).value.trim()] }));
                              (e.target as HTMLInputElement).value = "";
                            }
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* ── Precautions ── */}
                  <div className="space-y-3 border-t border-gray-100 dark:border-zinc-800 pt-3">
                    <div className="flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
                      <span className="text-xs text-gray-700 dark:text-zinc-300" style={{ fontWeight: 600 }}>Precautions</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 mb-1.5">
                      {manualAdvisory.precautions.map((p, i) => (
                        <span key={i} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.625rem] bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
                          {p}
                          <button onClick={() => setManualAdvisory(prev => ({ ...prev, precautions: prev.precautions.filter((_, ii) => ii !== i) }))} className="ml-0.5 hover:text-red-500"><X className="w-3 h-3" /></button>
                        </span>
                      ))}
                    </div>
                    <Input
                      placeholder="Type precaution & press Enter (e.g., Complete full course of medication)"
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && (e.target as HTMLInputElement).value.trim()) {
                          e.preventDefault();
                          setManualAdvisory(p => ({ ...p, precautions: [...p.precautions, (e.target as HTMLInputElement).value.trim()] }));
                          (e.target as HTMLInputElement).value = "";
                        }
                      }}
                    />
                  </div>

                  {/* ── Red Flags / Emergency ── */}
                  <div className="space-y-3 border-t border-gray-100 dark:border-zinc-800 pt-3">
                    <div className="flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-red-500" />
                      <span className="text-xs text-gray-700 dark:text-zinc-300" style={{ fontWeight: 600 }}>When to Seek Emergency Care</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 mb-1.5">
                      {manualAdvisory.redFlags.map((r, i) => (
                        <span key={i} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.625rem] bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800">
                          {r}
                          <button onClick={() => setManualAdvisory(p => ({ ...p, redFlags: p.redFlags.filter((_, ii) => ii !== i) }))} className="ml-0.5 hover:text-red-500"><X className="w-3 h-3" /></button>
                        </span>
                      ))}
                    </div>
                    <Input
                      placeholder="Type red flag & press Enter (e.g., High fever > 101°F)"
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && (e.target as HTMLInputElement).value.trim()) {
                          e.preventDefault();
                          setManualAdvisory(p => ({ ...p, redFlags: [...p.redFlags, (e.target as HTMLInputElement).value.trim()] }));
                          (e.target as HTMLInputElement).value = "";
                        }
                      }}
                    />
                  </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ═══ PATIENT EDUCATION CANVAS ═══ */}
      <PatientEducationCanvas
        open={showEducationCanvas}
        onClose={() => setShowEducationCanvas(false)}
        patientName={selectedSessionPatient.patientName}
        patientId={selectedSessionPatient.patientId}
        appointmentId={selectedSessionPatient.consultationId}
      />

      {/* ═══ PRESCRIPTION PREVIEW OVERLAY ═══ */}
      {showPreview && (() => {
        const previewDiagnoses = displayAiReportData?.diagnosisSummary ?? [];
        const vitals = selectedSessionPatient.vitals;
        const pt = selectedPatient;
        const previewDate = new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

        return (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-start justify-center overflow-y-auto cursor-pointer" onClick={() => setShowPreview(false)}>
            <div className="w-full max-w-[780px] my-8 mx-4" onClick={(e) => e.stopPropagation()}>

              {/* Top Actions */}
              <div className={`mb-3 flex flex-wrap items-center justify-between gap-2 ${MODAL_HEADER_BAND_CLASS}`}>
                <h2 className="text-lg leading-tight font-semibold tracking-tight">Prescription Preview</h2>
                <div className="flex items-center gap-1.5">
                  <Button variant="outline" size="sm" className="text-xs h-7 gap-1.5 bg-white/10 border-white/20 text-white hover:bg-white/20" onClick={() => { setShowPreview(false); handlePrint(); }}>
                    <Printer className="w-3 h-3" /> Print
                  </Button>
                  <Button variant="outline" size="sm" className="text-xs h-7 gap-1.5 bg-white/10 border-white/20 text-white hover:bg-white/20" onClick={() => { setShowPreview(false); handleSave(); }}>
                    <Save className="w-3 h-3" /> Save & Close
                  </Button>
                  <button type="button" aria-label="Close" onClick={() => setShowPreview(false)} className={MODAL_HEADER_CLOSE_CLASS}>
                    <X />
                  </button>
                </div>
              </div>

              {/* ── Paper ── */}
              <div className="bg-white dark:bg-zinc-950 rounded-lg shadow-2xl border border-gray-200 dark:border-zinc-800 overflow-hidden">
                {/* Top accent line */}
                <div className="h-1" style={{ backgroundColor: "var(--brand-primary)" }} />

                {/* Letterhead */}
                <div className="px-8 pt-5 pb-3 border-b-2 border-gray-900 dark:border-white">
                  <div className="flex items-start justify-between">
                    <div>
                      <h1 className="text-base text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>KLINIVATE HEALTH CLINIC</h1>
                      <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400 mt-0.5">Multi-Specialty Healthcare Center</p>
                      <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">MG Road, Bangalore, Karnataka — 560001 | +91 80 4567 8900</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>PRESCRIPTION</p>
                      <p className="text-xs text-gray-900 dark:text-white mt-0.5" style={{ fontWeight: 600 }}>{previewDate}</p>
                      <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">Ref: {selectedSessionPatient.tokenNo}</p>
                    </div>
                  </div>
                </div>

                <div className="px-8 py-4 space-y-4">
                  {/* Doctor & Patient Info — two column */}
                  <div className="grid grid-cols-2 gap-x-8 text-xs">
                    <div className="space-y-1">
                      <p className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-widest" style={{ fontWeight: 600 }}>Doctor</p>
                      <p className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{currentDoctor.name}</p>
                      <p className="text-gray-500 dark:text-zinc-400">{currentDoctor.speciality} | {currentDoctor.branch}</p>
                      <p className="text-gray-400 dark:text-zinc-500 text-[0.625rem]">Reg. No: KMC-2019-48721</p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-widest" style={{ fontWeight: 600 }}>Patient</p>
                      <p className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{selectedSessionPatient.patientName}</p>
                      <p className="text-gray-500 dark:text-zinc-400">{selectedSessionPatient.patientAge}Y / {selectedSessionPatient.patientGender} | ID: {selectedSessionPatient.patientCode} | {selectedSessionPatient.type}</p>
                      {pt?.bloodGroup && <p className="text-gray-400 dark:text-zinc-500 text-[0.625rem]">Blood Group: {pt.bloodGroup}</p>}
                      {pt?.allergies && pt.allergies.length > 0 && (
                        <p className="text-[0.625rem] text-red-600 dark:text-red-400" style={{ fontWeight: 500 }}>Allergies: {pt.allergies.join(", ")}</p>
                      )}
                    </div>
                  </div>

                  {/* Vitals Row */}
                  {vitals && (
                    <div className="flex flex-wrap gap-x-5 gap-y-1 py-2 px-3 rounded border border-gray-100 dark:border-zinc-800 bg-gray-50/50 dark:bg-zinc-900/30 text-[0.6875rem]">
                      <span className="text-gray-400 dark:text-zinc-500 uppercase text-[0.5625rem] tracking-wider mr-1" style={{ fontWeight: 600 }}>Vitals:</span>
                      <span className="text-gray-600 dark:text-zinc-300">BP <span style={{ fontWeight: 600 }} className="text-gray-900 dark:text-white">{vitals.bp}</span> mmHg</span>
                      <span className="text-gray-600 dark:text-zinc-300">Pulse <span style={{ fontWeight: 600 }} className="text-gray-900 dark:text-white">{vitals.pulse}</span> bpm</span>
                      <span className="text-gray-600 dark:text-zinc-300">Temp <span style={{ fontWeight: 600 }} className="text-gray-900 dark:text-white">{vitals.temp}</span> °F</span>
                      <span className="text-gray-600 dark:text-zinc-300">SpO₂ <span style={{ fontWeight: 600 }} className="text-gray-900 dark:text-white">{vitals.spo2}</span>%</span>
                      <span className="text-gray-600 dark:text-zinc-300">Wt <span style={{ fontWeight: 600 }} className="text-gray-900 dark:text-white">{vitals.weight}</span> kg</span>
                      <span className="text-gray-600 dark:text-zinc-300">Ht <span style={{ fontWeight: 600 }} className="text-gray-900 dark:text-white">{vitals.height}</span> cm</span>
                    </div>
                  )}

                  {/* Chief Complaint & Diagnosis */}
                  <div className="grid grid-cols-2 gap-x-8 text-xs">
                    <div>
                      <p className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-widest mb-1" style={{ fontWeight: 600 }}>Chief Complaint</p>
                      <p className="text-gray-900 dark:text-white">{selectedSessionPatient.chiefComplaint}</p>
                    </div>
                    <div>
                      <p className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-widest mb-1" style={{ fontWeight: 600 }}>Diagnosis</p>
                      {diagnosis ? (
                        <p className="text-gray-900 dark:text-white">{diagnosis}</p>
                      ) : previewDiagnoses.length > 0 ? (
                        <div className="space-y-0.5">
                          {previewDiagnoses.map((d: any, i: number) => (
                            <p key={i} className="text-gray-900 dark:text-white">
                              {d.name} {d.code !== "—" && <span className="text-gray-400 dark:text-zinc-500">({d.code})</span>}
                              {d.type === "Primary" && <span className="text-[0.5625rem] ml-1 text-gray-400 dark:text-zinc-500 italic">Primary</span>}
                            </p>
                          ))}
                        </div>
                      ) : selectedSessionPatient.diagnosis.length > 0 ? (
                        <p className="text-gray-900 dark:text-white">{selectedSessionPatient.diagnosis.join(", ")}</p>
                      ) : (
                        <p className="text-gray-400 dark:text-zinc-500 italic">Pending assessment</p>
                      )}
                    </div>
                  </div>

                  {/* ℞ Medications */}
                  <div>
                    <div className="flex items-baseline gap-2 mb-2 border-b border-gray-200 dark:border-zinc-800 pb-1.5">
                      <span className="text-xl text-gray-900 dark:text-white" style={{ fontWeight: 700, fontFamily: "serif" }}>℞</span>
                      <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>Medications ({items.length})</span>
                    </div>
                    {items.length > 0 ? (
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-gray-200 dark:border-zinc-700">
                            <th className="text-left py-1.5 pr-2 text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase" style={{ fontWeight: 600, width: "24px" }}>#</th>
                            <th className="text-left py-1.5 px-2 text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase" style={{ fontWeight: 600 }}>Medication</th>
                            <th className="text-left py-1.5 px-2 text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase" style={{ fontWeight: 600 }}>Dosage</th>
                            <th className="text-left py-1.5 px-2 text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase" style={{ fontWeight: 600 }}>Frequency</th>
                            <th className="text-left py-1.5 px-2 text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase" style={{ fontWeight: 600 }}>Route</th>
                            <th className="text-left py-1.5 px-2 text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase" style={{ fontWeight: 600 }}>Duration</th>
                            <th className="text-left py-1.5 pl-2 text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase" style={{ fontWeight: 600 }}>Instructions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {items.map((rx, i) => (
                            <tr key={rx.id} className="border-b border-gray-100 dark:border-zinc-800/50">
                              <td className="py-2 pr-2 text-gray-400 dark:text-zinc-500 align-top">{i + 1}.</td>
                              <td className="py-2 px-2 align-top">
                                <span className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{rx.medication}</span>
                                <span className="text-gray-400 dark:text-zinc-500"> ({rx.type})</span>
                              </td>
                              <td className="py-2 px-2 text-gray-700 dark:text-zinc-300 align-top">{rx.dosage}</td>
                              <td className="py-2 px-2 text-gray-700 dark:text-zinc-300 align-top">{rx.frequency}</td>
                              <td className="py-2 px-2 text-gray-700 dark:text-zinc-300 align-top">{rx.route}</td>
                              <td className="py-2 px-2 text-gray-700 dark:text-zinc-300 align-top">{rx.duration}</td>
                              <td className="py-2 pl-2 text-gray-500 dark:text-zinc-400 align-top italic">{rx.instructions || "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <p className="text-xs text-gray-400 dark:text-zinc-500 italic py-3">No medications prescribed</p>
                    )}
                  </div>

                  {/* ── Clinical Advisory (AI report OR Manual entry) ── */}
                  {prescribeMode !== "history" && (displayAiReportData ? (
                    <div className="border-t border-gray-200 dark:border-zinc-800 pt-3">
                      <p className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-widest mb-3" style={{ fontWeight: 600 }}>Clinical Advisory & Patient Instructions</p>

                      {/* Single connected bordered structure — horizontal lines only */}
                      <div className="text-[0.6875rem]">
                        {/* Row 1: Diet & Exercise */}
                        <div className="grid grid-cols-2 border-y border-gray-200 dark:border-zinc-700">
                        {/* Diet */}
                        <div className="p-3 border-r border-gray-200 dark:border-zinc-700">
                          <p className="text-xs text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>Diet Recommendations</p>
                          {displayAiReportData.dietRecommendations.map((d: any, i: number) => (
                            <div key={i} className="space-y-1.5">
                              <div>
                                <p className="text-[0.5625rem] text-gray-500 dark:text-zinc-400 uppercase mb-0.5" style={{ fontWeight: 600 }}>Include</p>
                                <ul className="space-y-0.5">
                                  {d.items.map((item: string, ii: number) => (
                                    <li key={ii} className="text-gray-700 dark:text-zinc-300 flex items-start gap-1.5">
                                      <span className="text-green-500 mt-px shrink-0">+</span>{item}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                              <div>
                                <p className="text-[0.5625rem] text-gray-500 dark:text-zinc-400 uppercase mb-0.5" style={{ fontWeight: 600 }}>Avoid</p>
                                <ul className="space-y-0.5">
                                  {d.avoid.map((item: string, ii: number) => (
                                    <li key={ii} className="text-gray-700 dark:text-zinc-300 flex items-start gap-1.5">
                                      <span className="text-red-400 mt-px shrink-0">−</span>{item}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                              {d.notes && <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400 italic mt-1.5">{d.notes}</p>}
                            </div>
                          ))}
                        </div>
                        {/* Exercise */}
                        <div className="p-3">
                          <p className="text-xs text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>Exercise Recommendations</p>
                          <div className="space-y-2">
                            {displayAiReportData.exerciseRecommendations.map((e: any, i: number) => (
                              <div key={i} className="text-gray-700 dark:text-zinc-300">
                                <span style={{ fontWeight: 600 }} className="text-gray-900 dark:text-white">{e.activity}</span> — {e.frequency}, {e.duration} ({e.intensity})
                                <br /><span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 italic">{e.precaution}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                        </div>

                        {/* Row 2: Follow-up header */}
                        <div className="px-3 pt-3 pb-1.5">
                          <p className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Follow-up Instructions</p>
                        </div>
                        {/* Row 2: Follow-up grid */}
                        <div className="grid grid-cols-3 border-y border-gray-200 dark:border-zinc-700">
                          <div className="p-3 border-r border-gray-200 dark:border-zinc-700">
                            <p className="text-[0.5625rem] text-gray-500 dark:text-zinc-400 uppercase mb-1" style={{ fontWeight: 600 }}>Next Visit</p>
                            <p className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{displayAiReportData.followUp.nextVisit}</p>
                          </div>
                          <div className="p-3 border-r border-gray-200 dark:border-zinc-700">
                            <p className="text-[0.5625rem] text-gray-500 dark:text-zinc-400 uppercase mb-1" style={{ fontWeight: 600 }}>Tests</p>
                            <ul className="space-y-0.5">
                              {displayAiReportData.followUp.tests.map((t: string, i: number) => (
                                <li key={i} className="text-gray-700 dark:text-zinc-300">• {t}</li>
                              ))}
                            </ul>
                          </div>
                          <div className="p-3">
                            <p className="text-[0.5625rem] text-gray-500 dark:text-zinc-400 uppercase mb-1" style={{ fontWeight: 600 }}>Monitoring</p>
                            <ul className="space-y-0.5">
                              {displayAiReportData.followUp.monitoring.map((m: string, i: number) => (
                                <li key={i} className="text-gray-700 dark:text-zinc-300">• {m}</li>
                              ))}
                            </ul>
                          </div>
                        </div>

                        {/* Row 3: Precautions & Red Flags */}
                        <div className="grid grid-cols-2 border-b border-gray-200 dark:border-zinc-700">
                        <div className="p-3 border-r border-gray-200 dark:border-zinc-700">
                          <p className="text-xs text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>Precautions</p>
                          {displayAiReportData.precautions.map((p: any, i: number) => (
                            <div key={i} className="mb-1.5">
                              <p className="text-[0.5625rem] text-gray-500 dark:text-zinc-400 uppercase mb-0.5" style={{ fontWeight: 600 }}>{p.category}</p>
                              <ul className="space-y-0.5">
                                {p.items.map((item: string, ii: number) => (
                                  <li key={ii} className="text-gray-700 dark:text-zinc-300">• {item}</li>
                                ))}
                              </ul>
                            </div>
                          ))}
                        </div>
                        <div className="p-3">
                          <p className="text-xs text-red-600 dark:text-red-400 mb-2" style={{ fontWeight: 600 }}>When to Seek Emergency Care</p>
                          <ul className="space-y-1">
                            {displayAiReportData.followUp.redFlags.map((r: string, i: number) => (
                              <li key={i} className="text-gray-700 dark:text-zinc-300 flex items-start gap-1.5">
                                <AlertTriangle className="w-3 h-3 text-red-400 shrink-0 mt-0.5" />{r}
                              </li>
                            ))}
                          </ul>
                        </div>
                        </div>
                      </div>
                    </div>
                  ) : hasManualAdvisory ? (
                    <div className="border-t border-gray-200 dark:border-zinc-800 pt-3">
                      <p className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-widest mb-3" style={{ fontWeight: 600 }}>Clinical Advisory & Patient Instructions</p>
                      <div className="text-[0.6875rem]">
                        {/* Row 1: Diet & Exercise */}
                        {(manualAdvisory.dietInclude.length > 0 || manualAdvisory.dietAvoid.length > 0 || manualAdvisory.dietNotes || manualAdvisory.exercises.length > 0) && (
                          <div className={`grid ${(manualAdvisory.dietInclude.length > 0 || manualAdvisory.dietAvoid.length > 0 || manualAdvisory.dietNotes) && manualAdvisory.exercises.length > 0 ? "grid-cols-2" : "grid-cols-1"} border-y border-gray-200 dark:border-zinc-700`}>
                            {(manualAdvisory.dietInclude.length > 0 || manualAdvisory.dietAvoid.length > 0 || manualAdvisory.dietNotes) && (
                              <div className={`p-3 ${manualAdvisory.exercises.length > 0 ? "border-r border-gray-200 dark:border-zinc-700" : ""}`}>
                                <p className="text-xs text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>Diet Recommendations</p>
                                <div className="space-y-1.5">
                                  {manualAdvisory.dietInclude.length > 0 && (
                                    <div>
                                      <p className="text-[0.5625rem] text-gray-500 dark:text-zinc-400 uppercase mb-0.5" style={{ fontWeight: 600 }}>Include</p>
                                      <ul className="space-y-0.5">
                                        {manualAdvisory.dietInclude.map((item, ii) => (
                                          <li key={ii} className="text-gray-700 dark:text-zinc-300 flex items-start gap-1.5">
                                            <span className="text-green-500 mt-px shrink-0">+</span>{item}
                                          </li>
                                        ))}
                                      </ul>
                                    </div>
                                  )}
                                  {manualAdvisory.dietAvoid.length > 0 && (
                                    <div>
                                      <p className="text-[0.5625rem] text-gray-500 dark:text-zinc-400 uppercase mb-0.5" style={{ fontWeight: 600 }}>Avoid</p>
                                      <ul className="space-y-0.5">
                                        {manualAdvisory.dietAvoid.map((item, ii) => (
                                          <li key={ii} className="text-gray-700 dark:text-zinc-300 flex items-start gap-1.5">
                                            <span className="text-red-400 mt-px shrink-0">−</span>{item}
                                          </li>
                                        ))}
                                      </ul>
                                    </div>
                                  )}
                                  {manualAdvisory.dietNotes && <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400 italic mt-1.5">{manualAdvisory.dietNotes}</p>}
                                </div>
                              </div>
                            )}
                            {manualAdvisory.exercises.length > 0 && (
                              <div className="p-3">
                                <p className="text-xs text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>Exercise Recommendations</p>
                                <div className="space-y-2">
                                  {manualAdvisory.exercises.filter(ex => ex.activity.trim()).map((ex, i) => (
                                    <div key={i} className="text-gray-700 dark:text-zinc-300">
                                      <span style={{ fontWeight: 600 }} className="text-gray-900 dark:text-white">{ex.activity}</span>
                                      {ex.detail && <> — {ex.detail}</>}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Row 2: Follow-up */}
                        {(manualAdvisory.followUpDate || manualAdvisory.followUpTests.length > 0 || manualAdvisory.followUpMonitoring.length > 0) && (
                          <>
                            <div className="px-3 pt-3 pb-1.5">
                              <p className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Follow-up Instructions</p>
                            </div>
                            <div className={`grid ${(() => { const c = [manualAdvisory.followUpDate, manualAdvisory.followUpTests.length > 0, manualAdvisory.followUpMonitoring.length > 0].filter(Boolean).length; return c === 3 ? "grid-cols-3" : c === 2 ? "grid-cols-2" : "grid-cols-1"; })()} border-y border-gray-200 dark:border-zinc-700`}>
                              {manualAdvisory.followUpDate && (
                                <div className={`p-3 ${(manualAdvisory.followUpTests.length > 0 || manualAdvisory.followUpMonitoring.length > 0) ? "border-r border-gray-200 dark:border-zinc-700" : ""}`}>
                                  <p className="text-[0.5625rem] text-gray-500 dark:text-zinc-400 uppercase mb-1" style={{ fontWeight: 600 }}>Next Visit</p>
                                  <p className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{manualAdvisory.followUpDate}</p>
                                </div>
                              )}
                              {manualAdvisory.followUpTests.length > 0 && (
                                <div className={`p-3 ${manualAdvisory.followUpMonitoring.length > 0 ? "border-r border-gray-200 dark:border-zinc-700" : ""}`}>
                                  <p className="text-[0.5625rem] text-gray-500 dark:text-zinc-400 uppercase mb-1" style={{ fontWeight: 600 }}>Tests</p>
                                  <ul className="space-y-0.5">
                                    {manualAdvisory.followUpTests.map((t, i) => (
                                      <li key={i} className="text-gray-700 dark:text-zinc-300">• {t}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                              {manualAdvisory.followUpMonitoring.length > 0 && (
                                <div className="p-3">
                                  <p className="text-[0.5625rem] text-gray-500 dark:text-zinc-400 uppercase mb-1" style={{ fontWeight: 600 }}>Monitoring</p>
                                  <ul className="space-y-0.5">
                                    {manualAdvisory.followUpMonitoring.map((m, i) => (
                                      <li key={i} className="text-gray-700 dark:text-zinc-300">• {m}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                            </div>
                          </>
                        )}

                        {/* Row 3: Precautions & Red Flags */}
                        {(manualAdvisory.precautions.length > 0 || manualAdvisory.redFlags.length > 0) && (
                          <div className={`grid ${manualAdvisory.precautions.length > 0 && manualAdvisory.redFlags.length > 0 ? "grid-cols-2" : "grid-cols-1"} border-b border-gray-200 dark:border-zinc-700`}>
                            {manualAdvisory.precautions.length > 0 && (
                              <div className={`p-3 ${manualAdvisory.redFlags.length > 0 ? "border-r border-gray-200 dark:border-zinc-700" : ""}`}>
                                <p className="text-xs text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>Precautions</p>
                                <ul className="space-y-0.5">
                                  {manualAdvisory.precautions.map((item, i) => (
                                    <li key={i} className="text-gray-700 dark:text-zinc-300">• {item}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {manualAdvisory.redFlags.length > 0 && (
                              <div className="p-3">
                                <p className="text-xs text-red-600 dark:text-red-400 mb-2" style={{ fontWeight: 600 }}>When to Seek Emergency Care</p>
                                <ul className="space-y-1">
                                  {manualAdvisory.redFlags.map((r, i) => (
                                    <li key={i} className="text-gray-700 dark:text-zinc-300 flex items-start gap-1.5">
                                      <AlertTriangle className="w-3 h-3 text-red-400 shrink-0 mt-0.5" />{r}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : null)}

                  {/* Additional Notes */}
                  {prescribeMode !== "history" && additionalNotes && (
                    <div className="border-t border-gray-100 dark:border-zinc-800 pt-2">
                      <p className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-widest mb-0.5" style={{ fontWeight: 600 }}>Additional Notes</p>
                      <p className="text-[0.6875rem] text-gray-700 dark:text-zinc-300">{additionalNotes}</p>
                    </div>
                  )}
                </div>

                {/* ── Footer / Signature ── */}
                <div className="border-t-2 border-gray-900 dark:border-white mx-0" />
                <div className="px-8 py-4 flex justify-between items-end">
                  <div className="text-[0.625rem] text-gray-400 dark:text-zinc-500 space-y-0.5">
                    <p>This is a computer-generated prescription.</p>
                    <p>Valid for 30 days from date of issue.</p>
                    <p className="text-gray-300 dark:text-zinc-600">{new Date().toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</p>
                  </div>
                  <div className="text-right min-w-[180px]">
                    <div className="h-8" />
                    <div className="border-t border-gray-900 dark:border-white pt-1.5">
                      <p className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{currentDoctor.name}</p>
                      <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400">{currentDoctor.speciality}</p>
                      <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">KMC Reg: KMC-2019-48721</p>
                    </div>
                  </div>
                </div>

                {/* Bottom accent */}
                <div className="h-1" style={{ backgroundColor: "var(--brand-primary)" }} />
              </div>
            </div>
          </div>
        );
      })()}
    </>
  );
}











