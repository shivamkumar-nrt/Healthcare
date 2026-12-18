import type {
  AppointmentFollowUpFrequency,
  AppointmentPrescriptionAiState,
  AppointmentPrescriptionDetail,
  UpsertAppointmentPrescriptionPayload,
} from "@/services/appointments.service";

import {
  advisedProceduresFromDetail,
  toAdvisedProceduresPayload,
  type AdvisedProcedureDraft,
} from "./consultation-advised-procedures.helpers";
import type { AiPrescriptionSuggestionDraft } from "./ai-prescription-session.helpers";
import {
  resolvePrescriptionMedicineId,
  type PharmacyMasterMedicine,
} from "./pharmacy-medicine-match.helpers";

export type StartConsultationComposerMode = "quick" | "ai" | null;

export interface StartConsultationDiagnosisDraft {
  id: string;
  code: string;
  description: string;
  type: string;
}

export interface StartConsultationPrescriptionDraftItem {
  id: string;
  medication: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions: string;
  /** "After Meal", "At Bedtime"; empty when not chosen. */
  timing?: string;
  /** A delayed start, "Day 3"; empty means from today. */
  startFrom?: string;
  type?: string;
  route?: string;
  rawText?: string;
  /**
   * The pharmacy medicine picked for this line. Set when it is chosen from the
   * catalogue, cleared when the name is edited by hand.
   */
  medicineId?: string;
}

export interface StartConsultationHydratedPrescriptionState {
  composerMode: StartConsultationComposerMode;
  diagnosis: StartConsultationDiagnosisDraft[];
  prescriptions: StartConsultationPrescriptionDraftItem[];
  clinicalNotes: string;
  symptoms: string[];
  allergies: string[];
  followUpCount: string;
  followUpFrequency: AppointmentFollowUpFrequency | "";
  /** The date the follow-up falls due, as shown in the section's calendar. */
  followUpDate: string;
  followUpNotes: string;
  /** The Examination tab — saved inside the notes, under its own marker. */
  examination: string;
  /** Procedures advised in this consultation, each with its own instruction. */
  advisedProcedures: AdvisedProcedureDraft[];
  /** Advice for the patient. A real field, not a marker inside the notes blob. */
  advice: string;
  /** Instructions covering the whole prescription, not a single medicine. */
  generalInstructions: string;
  aiState: AppointmentPrescriptionAiState | null;
}

export interface StartConsultationAiDraft {
  chiefComplaint: string;
  clinicalNotes: string;
  symptoms: string[];
  allergies: string[];
  diagnosis: Array<{
    code: string;
    description: string;
    type: string;
  }>;
  labOrders: string[];
  procedures: string[];
  followUpDate: string;
  followUpTime: string;
  followUpNotes: string;
  /*
   * Everything else the AI Scribe heard (16-10-2026), so each field the
   * conversation touched lands on the consultation form and is saved with it
   * rather than staying inside the AI report.
   */
  /** Past illness, family and medication history, as said. */
  history: string;
  examination: string;
  advice: string;
  generalInstructions: string;
  /** Repeat visits asked for, e.g. "3" × "weekly". */
  followUpCount: string;
  followUpFrequency: string;
  /** Vitals as spoken, each "" when not said. */
  vitals: StartConsultationAiVitals;
  dietInclude: string[];
  dietAvoid: string[];
  dietNotes: string;
  exercises: Array<{ activity: string; detail: string }>;
  precautions: string[];
  redFlags: string[];
  followUpMonitoring: string[];
}

export interface StartConsultationAiVitals {
  systolic: string;
  diastolic: string;
  pulse: string;
  temp: string;
  spo2: string;
  weight: string;
  height: string;
  respiratoryRate: string;
}

const SYMPTOMS_MARKER = "[START_CONSULTATION_SYMPTOMS]";
const ALLERGIES_MARKER = "[START_CONSULTATION_ALLERGIES]";
const FOLLOW_UP_NOTES_MARKER = "[START_CONSULTATION_FOLLOW_UP_NOTES]";
// The Examination tab, saved with the notes since 06-10-2026.
const EXAMINATION_MARKER = "[START_CONSULTATION_EXAMINATION]";

const ADDITIONAL_NOTES_MARKERS = [
  SYMPTOMS_MARKER,
  ALLERGIES_MARKER,
  FOLLOW_UP_NOTES_MARKER,
  EXAMINATION_MARKER,
] as const;

interface PrePrescriptionIntake {
  chiefComplaint: string | null;
  problemSummary: string | null;
  symptoms: string[];
  allergies: string[];
  currentMedications: string[];
  medicalHistory: string[];
  redFlags: string[];
  notes: string | null;
}

function normalizeIntakeText(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeIntakeStringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return [
    ...new Set(
      value
        .map((item) => (typeof item === "string" ? item.trim() : ""))
        .filter(Boolean),
    ),
  ];
}

function normalizeAiDraftStringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return [
    ...new Set(
      value
        .map((item) => {
          if (typeof item === "string") {
            return item.trim();
          }
          if (item && typeof item === "object" && !Array.isArray(item)) {
            const record = item as Record<string, unknown>;
            const label =
              normalizeIntakeText(record.name) ??
              normalizeIntakeText(record.testName) ??
              normalizeIntakeText(record.procedureName) ??
              normalizeIntakeText(record.symptom) ??
              normalizeIntakeText(record.description) ??
              normalizeIntakeText(record.text);
            return label ?? "";
          }
          return "";
        })
        .filter(Boolean),
    ),
  ];
}

/** The first list when it has anything in it, else the second (or none). */
function nonEmptyOr<T>(
  saved: readonly T[] | null | undefined,
  fallback: readonly T[] | null | undefined,
): T[] {
  return saved && saved.length > 0 ? [...saved] : [...(fallback ?? [])];
}

function getRecord(value: unknown): Record<string, unknown> {

  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function normalizeIsoDate(value: unknown): string {
  const text = normalizeIntakeText(value);
  return text && /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
}

function normalizeTime(value: unknown): string {
  const text = normalizeIntakeText(value);
  return text && /^([01]\d|2[0-3]):([0-5]\d)$/.test(text) ? text : "";
}

function normalizeDiagnosisDrafts(
  value: unknown,
): StartConsultationAiDraft["diagnosis"] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((item, index) => {
      if (typeof item === "string") {
        const parts = item.match(/^(.+)\s*\((.+)\)$/);
        return {
          code: parts?.[2]?.trim() || "",
          description: parts?.[1]?.trim() || item.trim(),
          type: index === 0 ? "Primary" : "Secondary",
        };
      }

      const record = getRecord(item);
      const description =
        normalizeIntakeText(record.description) ??
        normalizeIntakeText(record.name) ??
        normalizeIntakeText(record.diagnosis) ??
        "";
      return {
        code: normalizeIntakeText(record.code) ?? "",
        description,
        type:
          normalizeIntakeText(record.type) ??
          (index === 0 ? "Primary" : "Secondary"),
      };
    })
    .filter((item) => item.description.length > 0);
}

function extractPrePrescriptionIntake(
  aiState: AppointmentPrescriptionAiState | null | undefined,
): PrePrescriptionIntake | null {
  const payload = aiState?.reportPayload?.prePrescriptionIntake;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }

  const intake = payload as Record<string, unknown>;
  return {
    chiefComplaint: normalizeIntakeText(intake.chiefComplaint),
    problemSummary: normalizeIntakeText(intake.problemSummary),
    symptoms: normalizeIntakeStringList(intake.symptoms),
    allergies: normalizeIntakeStringList(intake.allergies),
    currentMedications: normalizeIntakeStringList(intake.currentMedications),
    medicalHistory: normalizeIntakeStringList(intake.medicalHistory),
    redFlags: normalizeIntakeStringList(intake.redFlags),
    notes: normalizeIntakeText(intake.notes),
  };
}

/** A number as spoken ("98.6", "72 bpm") as the form's string, else "". */
function aiNumber(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  if (typeof value === "string") {
    const match = value.match(/-?\d+(?:\.\d+)?/);
    return match ? match[0] : "";
  }
  return "";
}

/**
 * The vitals the conversation mentioned: the draft's own numbers only. The
 * report's free-text assessment is not read - the model is also given the
 * patient's recent vitals, so a number there may be another visit's, and it
 * would land in today's empty boxes (27-10-2026).
 */
function extractAiVitals(draftVitals: Record<string, unknown>): StartConsultationAiVitals {
  const bp = String(draftVitals.bp ?? "");
  const bpMatch = bp.match(/(\d{2,3})\s*\/\s*(\d{2,3})/);
  const pick = (key: string) => aiNumber(draftVitals[key]);
  return {
    systolic: bpMatch?.[1] ?? "",
    diastolic: bpMatch?.[2] ?? "",
    pulse: pick("pulse"),
    temp: aiNumber(draftVitals.temperature) || aiNumber(draftVitals.temp),
    spo2: pick("spo2"),
    weight: pick("weight"),
    height: pick("height"),
    respiratoryRate: pick("respiratoryRate"),
  };
}

/** The report's diet, exercise and precaution advice, as the payload stores it. */
function extractAiAdvisory(payload: Record<string, unknown>) {
  const diet = Array.isArray(payload.dietRecommendations)
    ? payload.dietRecommendations.map(getRecord)
    : [];
  const exercises = Array.isArray(payload.exerciseRecommendations)
    ? payload.exerciseRecommendations
        .map(getRecord)
        .map((row) => ({
          activity: normalizeIntakeText(row.activity) ?? "",
          detail: [row.frequency, row.duration, row.intensity, row.precaution]
            .map((part) => normalizeIntakeText(part))
            .filter((part): part is string => Boolean(part))
            .join(" · "),
        }))
        .filter((row) => row.activity)
    : [];
  const precautions = Array.isArray(payload.precautions)
    ? payload.precautions.flatMap((entry) => {
        const row = getRecord(entry);
        const items = normalizeAiDraftStringList(row.items);
        return items.length > 0 ? items : normalizeAiDraftStringList([entry]);
      })
    : [];
  return {
    dietInclude: [...new Set(diet.flatMap((row) => normalizeAiDraftStringList(row.items)))],
    dietAvoid: [...new Set(diet.flatMap((row) => normalizeAiDraftStringList(row.avoid)))],
    dietNotes: diet
      .map((row) => normalizeIntakeText(row.notes))
      .filter((note): note is string => Boolean(note))
      .join("\n"),
    exercises,
    precautions: [...new Set(precautions)],
  };
}

export function extractStartConsultationDraftFromAiState(
  aiState: AppointmentPrescriptionAiState | null | undefined,
): StartConsultationAiDraft {
  const payload = getRecord(aiState?.reportPayload);
  const draft = getRecord(payload.consultationDraft);
  const payloadFollowUp = getRecord(payload.followUp);
  const draftFollowUp = getRecord(draft.followUp);
  const followUp = { ...payloadFollowUp, ...draftFollowUp };
  const intake = extractPrePrescriptionIntake(aiState);

  const symptoms =
    normalizeAiDraftStringList(draft.symptoms).length > 0
      ? normalizeAiDraftStringList(draft.symptoms)
      : normalizeAiDraftStringList(payload.symptomsDetected).length > 0
        ? normalizeAiDraftStringList(payload.symptomsDetected)
        : (intake?.symptoms ?? []);
  const allergies =
    normalizeAiDraftStringList(draft.allergies).length > 0
      ? normalizeAiDraftStringList(draft.allergies)
      : normalizeAiDraftStringList(payload.allergiesIdentified).length > 0
        ? normalizeAiDraftStringList(payload.allergiesIdentified)
        : (intake?.allergies ?? []);
  const clinicalNotes =
    normalizeIntakeText(draft.clinicalNotes) ??
    normalizeIntakeText(draft.clinicNotes) ??
    buildClinicalNotesFromPrePrescriptionIntake(intake);

  return {
    chiefComplaint:
      normalizeIntakeText(draft.chiefComplaint) ?? intake?.chiefComplaint ?? "",
    clinicalNotes,
    symptoms,
    allergies,
    diagnosis:
      normalizeDiagnosisDrafts(draft.diagnosis).length > 0
        ? normalizeDiagnosisDrafts(draft.diagnosis)
        : normalizeDiagnosisDrafts(payload.diagnosisSummary),
    labOrders:
      normalizeAiDraftStringList(draft.labOrders).length > 0
        ? normalizeAiDraftStringList(draft.labOrders)
        : normalizeAiDraftStringList(followUp.tests),
    procedures: normalizeAiDraftStringList(draft.procedures),
    followUpDate: normalizeIsoDate(followUp.nextVisit),
    followUpTime: normalizeTime(followUp.time ?? followUp.startTime),
    history: normalizeIntakeText(draft.history) ?? "",
    examination: normalizeIntakeText(draft.examination) ?? "",
    advice: normalizeIntakeText(draft.advice) ?? "",
    generalInstructions: normalizeIntakeText(draft.generalInstructions) ?? "",
    followUpCount: aiNumber(followUp.count),
    followUpFrequency: ["daily", "weekly", "monthly"].includes(
      String(followUp.frequency ?? "").toLowerCase(),
    )
      ? String(followUp.frequency).toLowerCase()
      : "",
    vitals: extractAiVitals(getRecord(draft.vitals)),
    ...extractAiAdvisory(payload),
    redFlags: normalizeAiDraftStringList(payloadFollowUp.redFlags),
    followUpMonitoring: normalizeAiDraftStringList(payloadFollowUp.monitoring),
    followUpNotes:
      normalizeIntakeText(followUp.notes) ??
      [
        ...normalizeAiDraftStringList(followUp.monitoring).map(
          (item) => `Monitoring: ${item}`,
        ),
        ...normalizeAiDraftStringList(followUp.redFlags).map(
          (item) => `Red flag: ${item}`,
        ),
      ].join("\n"),
  };
}

function buildClinicalNotesFromPrePrescriptionIntake(
  intake: PrePrescriptionIntake | null,
): string {
  if (!intake) {
    return "";
  }

  return [
    intake.problemSummary ? `Problem: ${intake.problemSummary}` : null,
    intake.notes,
    intake.currentMedications.length > 0
      ? `Current medications: ${intake.currentMedications.join(", ")}`
      : null,
    intake.medicalHistory.length > 0
      ? `History: ${intake.medicalHistory.join(", ")}`
      : null,
    intake.redFlags.length > 0
      ? `Red flags: ${intake.redFlags.join(", ")}`
      : null,
  ]
    .filter((line): line is string => Boolean(line?.trim()))
    .join("\n");
}

function splitMarkerSection(value: string): string[] {
  return value
    .split("\n")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function buildDiagnosisItems(
  diagnosis: string[] = [],
): StartConsultationDiagnosisDraft[] {
  return diagnosis.map((entry, index) => {
    const parts = entry.match(/^(.+)\s*\((.+)\)$/);
    return {
      id: `diag-${index}`,
      code: parts?.[2]?.trim() || "",
      description: parts?.[1]?.trim() || entry.trim(),
      type: index === 0 ? "Primary" : "Secondary",
    };
  });
}

export function parseStartConsultationAdditionalNotes(
  additionalNotes: string | null | undefined,
): {
  clinicalNotes: string;
  symptoms: string[];
  allergies: string[];
  followUpNotes: string;
  examination: string;
} {
  const value = additionalNotes?.trim() ?? "";

  if (!value) {
    return {
      clinicalNotes: "",
      symptoms: [],
      allergies: [],
      followUpNotes: "",
      examination: "",
    };
  }

  const markerPositions = ADDITIONAL_NOTES_MARKERS.map((marker) => ({
    marker,
    index: value.indexOf(marker),
  }))
    .filter((item) => item.index >= 0)
    .sort((left, right) => left.index - right.index);

  if (markerPositions.length === 0) {
    return {
      clinicalNotes: value,
      symptoms: [],
      allergies: [],
      followUpNotes: "",
      examination: "",
    };
  }

  const clinicalNotes = value.slice(0, markerPositions[0]?.index ?? 0).trim();
  const sections = new Map<string, string>();

  markerPositions.forEach((item, index) => {
    const start = item.index + item.marker.length;
    const end = markerPositions[index + 1]?.index ?? value.length;
    sections.set(item.marker, value.slice(start, end).trim());
  });

  return {
    clinicalNotes,
    symptoms: splitMarkerSection(sections.get(SYMPTOMS_MARKER) ?? ""),
    allergies: splitMarkerSection(sections.get(ALLERGIES_MARKER) ?? ""),
    followUpNotes: sections.get(FOLLOW_UP_NOTES_MARKER) ?? "",
    examination: sections.get(EXAMINATION_MARKER) ?? "",
  };
}

export function serializeStartConsultationAdditionalNotes(
  clinicalNotes: string,
  symptoms: string[],
  allergies: string[],
  followUpNotes: string,
  examination = "",
): string | undefined {
  const normalizedClinicalNotes = clinicalNotes.trim();
  const normalizedSymptoms = symptoms
    .map((item) => item.trim())
    .filter(Boolean);
  const normalizedAllergies = allergies
    .map((item) => item.trim())
    .filter(Boolean);
  const normalizedFollowUpNotes = followUpNotes.trim();
  const normalizedExamination = examination.trim();

  if (
    !normalizedClinicalNotes &&
    normalizedSymptoms.length === 0 &&
    normalizedAllergies.length === 0 &&
    !normalizedFollowUpNotes &&
    !normalizedExamination
  ) {
    return undefined;
  }

  const sections: string[] = [];

  if (normalizedClinicalNotes) {
    sections.push(normalizedClinicalNotes);
  }

  if (normalizedSymptoms.length > 0) {
    sections.push(`${SYMPTOMS_MARKER}\n${normalizedSymptoms.join("\n")}`);
  }

  if (normalizedAllergies.length > 0) {
    sections.push(`${ALLERGIES_MARKER}\n${normalizedAllergies.join("\n")}`);
  }

  if (normalizedFollowUpNotes) {
    sections.push(`${FOLLOW_UP_NOTES_MARKER}\n${normalizedFollowUpNotes}`);
  }

  if (normalizedExamination) {
    sections.push(`${EXAMINATION_MARKER}\n${normalizedExamination}`);
  }

  return sections.join("\n\n");
}

export function hasPersistableAiState(
  aiState: AppointmentPrescriptionAiState | null | undefined,
): boolean {
  if (!aiState) {
    return false;
  }

  return (
    aiState.transcript.length > 0 ||
    aiState.suggestions.length > 0 ||
    aiState.recording !== null ||
    aiState.reportPayload !== null ||
    aiState.reportReady ||
    aiState.reportProgress > 0 ||
    aiState.reportStep !== null ||
    Object.keys(aiState.aiReportSections).length > 0
  );
}

export function mergeStartConsultationAiState(input: {
  currentAiState?: AppointmentPrescriptionAiState | null;
  transcriptLines: string[];
  suggestions: AiPrescriptionSuggestionDraft[];
  recording: AppointmentPrescriptionAiState["recording"] | null;
}): AppointmentPrescriptionAiState | null {
  const { currentAiState, transcriptLines, suggestions, recording } = input;

  if (
    !currentAiState &&
    transcriptLines.length === 0 &&
    suggestions.length === 0 &&
    recording === null
  ) {
    return null;
  }

  return {
    transcript: transcriptLines,
    suggestions: suggestions.map((item) => ({
      medication: item.medication,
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
    reportReady: currentAiState?.reportReady ?? false,
    reportProgress: currentAiState?.reportProgress ?? 0,
    reportStep: currentAiState?.reportStep ?? null,
    aiReportSections: currentAiState?.aiReportSections ?? {},
    reportPayload: currentAiState?.reportPayload ?? null,
    recording: recording ?? currentAiState?.recording ?? null,
    requestDebug: currentAiState?.requestDebug ?? null,
  };
}

export function mapPrescriptionDetailToStartConsultationState(
  detail: AppointmentPrescriptionDetail,
): StartConsultationHydratedPrescriptionState {
  const parsedNotes = parseStartConsultationAdditionalNotes(
    detail.additionalNotes,
  );
  const prePrescriptionIntake = extractPrePrescriptionIntake(detail.aiState);
  const intakeClinicalNotes = buildClinicalNotesFromPrePrescriptionIntake(
    prePrescriptionIntake,
  );

  return {
    composerMode:
      detail.context.entryMode === "ai"
        ? "ai"
        : detail.context.entryMode === "smart"
          ? "quick"
          : null,
    diagnosis: buildDiagnosisItems(detail.diagnosis ?? []),
    prescriptions: (detail.items ?? []).map((item, index) => ({
      id: item.id || `saved-rx-${index}`,
      medication: item.medication || "",
      dosage: item.dosage || "",
      frequency: item.frequency || "",
      duration: item.duration || "",
      instructions: item.instructions || "",
      timing: item.timing || "",
      startFrom: item.startFrom || "",
      type: item.type || undefined,
      route: item.route || undefined,
      rawText: item.rawText || undefined,
      medicineId: item.medicineId || undefined,
    })),
    clinicalNotes: parsedNotes.clinicalNotes || intakeClinicalNotes,
    symptoms:
      parsedNotes.symptoms.length > 0
        ? parsedNotes.symptoms
        : (prePrescriptionIntake?.symptoms ?? []),
    allergies:
      parsedNotes.allergies.length > 0
        ? parsedNotes.allergies
        : (prePrescriptionIntake?.allergies ?? []),
    followUpCount:
      detail.followUpCount != null ? String(detail.followUpCount) : "",
    followUpFrequency: detail.followUpFrequency ?? "",
    // A saved date is the doctor's decision, so it is restored as-is rather
    // than recomputed from the number and frequency on reopening.
    followUpDate: detail.followUpDate ?? "",
    followUpNotes: parsedNotes.followUpNotes,
    examination: parsedNotes.examination,
    advisedProcedures: advisedProceduresFromDetail(detail),
    advice: detail.advice ?? "",
    generalInstructions: detail.generalInstructions ?? "",
    aiState: detail.aiState ?? null,
  };
}

const MAX_FOLLOW_UP_COUNT = 52;

// The follow-up plan captures a recurrence count (e.g. "3 times"); anything
// non-numeric or below 1 means "not set", and we clamp to the backend ceiling.
function normalizeFollowUpCount(value: string): number | undefined {
  const parsed = Number.parseInt(value.trim(), 10);
  if (!Number.isInteger(parsed) || parsed < 1) {
    return undefined;
  }
  return Math.min(parsed, MAX_FOLLOW_UP_COUNT);
}

function resolveEntryMode(
  composerMode: StartConsultationComposerMode,
  aiState: AppointmentPrescriptionAiState | null,
): "manual" | "smart" | "ai" {
  if (composerMode === "ai") {
    return "ai";
  }

  if (composerMode === "quick") {
    return "smart";
  }

  return hasPersistableAiState(aiState) ? "ai" : "manual";
}

export function buildStartConsultationPrescriptionPayload(input: {
  status: "drafted" | "prescribed";
  composerMode: StartConsultationComposerMode;
  diagnosis: StartConsultationDiagnosisDraft[];
  prescriptions: StartConsultationPrescriptionDraftItem[];
  clinicalNotes: string;
  symptoms: string[];
  allergies: string[];
  followUpCount: string;
  followUpFrequency: AppointmentFollowUpFrequency | "";
  /** The date the follow-up falls due, as shown in the section's calendar. */
  followUpDate: string;
  followUpNotes: string;
  /** The Examination tab; optional so older callers need not pass it. */
  examination?: string;
  advisedProcedures: AdvisedProcedureDraft[];
  advice: string;
  generalInstructions: string;
  aiState: AppointmentPrescriptionAiState | null;
  existingDetail?: AppointmentPrescriptionDetail | null;
  /** The pharmacy catalogue the pad searched, used to link each line to its medicine. */
  medicines?: ReadonlyArray<PharmacyMasterMedicine & { id: string }>;
}): UpsertAppointmentPrescriptionPayload {
  const entryMode = resolveEntryMode(input.composerMode, input.aiState);
  const prePrescriptionIntake = extractPrePrescriptionIntake(input.aiState);
  const aiDraft =
    input.aiState && entryMode === "ai"
      ? extractStartConsultationDraftFromAiState(input.aiState)
      : null;
  const shouldPersistAiState =
    Boolean(input.aiState) &&
    (entryMode === "ai" || Boolean(prePrescriptionIntake));

  return {
    status: input.status,
    entryMode,
    diagnosis: input.diagnosis
      .map((item) => {
        const description = item.description.trim();
        const code = item.code.trim();
        if (!description) {
          return "";
        }
        return code ? `${description} (${code})` : description;
      })
      .filter(Boolean),
    additionalNotes: serializeStartConsultationAdditionalNotes(
      input.clinicalNotes,
      input.symptoms,
      input.allergies,
      input.followUpNotes,
      input.examination ?? "",
    ),
    items: input.prescriptions.map((item) => ({
      id:
        item.id.startsWith("saved-rx-") || item.id.startsWith("rx-")
          ? undefined
          : item.id,
      medication: item.medication,
      medicineId: resolvePrescriptionMedicineId(item, input.medicines ?? []),
      type: item.type,
      dosage: item.dosage,
      frequency: item.frequency,
      route: item.route,
      duration: item.duration,
      timing: item.timing?.trim() || undefined,
      startFrom: item.startFrom?.trim() || undefined,
      instructions: item.instructions,
      rawText: item.rawText,
    })),
    // What was saved before wins; otherwise what the AI Scribe heard, so the
    // advice given in the conversation is saved rather than left in its report.
    dietInclude: nonEmptyOr(input.existingDetail?.dietInclude, aiDraft?.dietInclude),
    dietAvoid: nonEmptyOr(input.existingDetail?.dietAvoid, aiDraft?.dietAvoid),
    dietNotes:
      input.existingDetail?.dietNotes || aiDraft?.dietNotes || undefined,
    // Exercises are carried through untouched from what was loaded, so an entry
    // without an activity must be dropped rather than forwarded: the API
    // requires a non-empty activity and rejects the whole prescription
    // otherwise. The server now normalises these on read, but a save must not
    // depend on that — this is the last point before the request goes out.
    exercises: nonEmptyOr(input.existingDetail?.exercises, aiDraft?.exercises)
      .filter((item) => Boolean(item.activity?.trim()))
      .map((item) => ({
        activity: item.activity.trim(),
        detail: item.detail?.trim() || undefined,
      })),
    followUpCount: normalizeFollowUpCount(input.followUpCount),
    followUpFrequency: input.followUpFrequency || undefined,
    followUpDate: input.followUpDate || undefined,
    followUpTime:
      input.existingDetail?.followUpTime || aiDraft?.followUpTime || undefined,
    followUpTests: input.existingDetail?.followUpTests ?? [],
    followUpMonitoring: nonEmptyOr(
      input.existingDetail?.followUpMonitoring,
      aiDraft?.followUpMonitoring,
    ),
    precautions: nonEmptyOr(input.existingDetail?.precautions, aiDraft?.precautions),
    redFlags: nonEmptyOr(input.existingDetail?.redFlags, aiDraft?.redFlags),
    // The list alone: the server derives plannedProcedures and
    // procedureInstructions from it, so they cannot disagree.
    advisedProcedures: toAdvisedProceduresPayload(input.advisedProcedures),
    // `undefined` rather than "" so clearing the box stores NULL, matching how
    // every other nullable text field on this payload behaves.
    advice: input.advice.trim() || undefined,
    generalInstructions: input.generalInstructions.trim() || undefined,
    aiState:
      shouldPersistAiState && input.aiState
        ? {
            transcript: input.aiState.transcript,
            suggestions:
              entryMode === "ai"
                ? input.aiState.suggestions.map((item) => ({
                    medication: item.medication,
                    type: item.type,
                    dosage: item.dosage,
                    frequency: item.frequency,
                    route: item.route,
                    duration: item.duration,
                    instructions: item.instructions,
                    quantity: item.quantity,
                    refills: item.refills,
                    rawText: item.rawText,
                    timing: item.timing ?? undefined,
                    startFrom: item.startFrom ?? undefined,
                  }))
                : [],
            reportReady: input.aiState.reportReady,
            reportProgress: input.aiState.reportProgress,
            reportStep: input.aiState.reportStep ?? undefined,
            aiReportSections:
              entryMode === "ai"
                ? input.aiState.aiReportSections
                : { prePrescriptionIntake: true },
            reportPayload:
              entryMode === "ai"
                ? input.aiState.reportPayload
                : { prePrescriptionIntake },
            recording: input.aiState.recording,
            requestDebug: input.aiState.requestDebug,
          }
        : undefined,
  };
}

/**
 * Ranks the pharmacy catalogue against what the doctor has typed into a manual
 * Rx row's medication field.
 *
 * EVERY match is returned, not a top-N slice - a doctor searching for a drug
 * must be able to reach any medicine the pharmacy actually stocks, so the list
 * is scrolled in the UI rather than truncated here. Pass `limit` only where a
 * caller genuinely needs a cap.
 *
 * Ordering: brand-name prefix matches first because that is what a doctor types,
 * then anything containing the query, then matches on the generic name, code or
 * strength - so "isotretinoin" still surfaces "Sotret 20mg Capsule" and a code
 * like "MED-000001" resolves too. Only active medicines are offered, and an
 * empty query offers nothing so the dropdown stays shut until typing starts.
 */
export function filterMedicationSuggestions<
  T extends {
    name: string;
    genericName?: string;
    code?: string;
    strength?: string;
    isActive?: boolean;
  },
>(catalogue: readonly T[], query: string, limit?: number): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return [];
  }

  const namePrefix: T[] = [];
  const nameContains: T[] = [];
  const otherFieldContains: T[] = [];

  for (const item of catalogue) {
    if (item.isActive === false) {
      continue;
    }
    const name = item.name?.toLowerCase() ?? "";

    if (name.startsWith(needle)) {
      namePrefix.push(item);
      continue;
    }
    if (name.includes(needle)) {
      nameContains.push(item);
      continue;
    }
    const others = [item.genericName, item.code, item.strength]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (others.includes(needle)) {
      otherFieldContains.push(item);
    }
  }

  const ranked = [...namePrefix, ...nameContains, ...otherFieldContains];
  return typeof limit === "number" ? ranked.slice(0, Math.max(0, limit)) : ranked;
}

/**
 * Merges the prefetched medicine catalogue with whatever the server's own search
 * returned, de-duplicated by id.
 *
 * The prefetch keeps typing instant; the server search reaches medicines that sit
 * outside it. Local entries win on collision because they are what the rest of the
 * consultation screen (the Smart composer especially) is already working from.
 */
export function mergeMedicineCatalogues<T extends { id: string }>(
  local: readonly T[],
  remote: readonly T[],
): T[] {
  if (remote.length === 0) {
    return local as T[];
  }
  const seen = new Set(local.map((item) => item.id));
  return [...local, ...remote.filter((item) => !seen.has(item.id))];
}
