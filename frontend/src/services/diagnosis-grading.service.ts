"use client";

import { clientApi } from "@/lib/client-api";

export type GradingFieldKind = "lesion" | "location" | "associated";

export interface GradingField {
  kind: GradingFieldKind;
  field: string;
  /** 10 for lesion types, 5 for locations and associated findings. */
  max: number;
}

export interface GradingBand {
  min: number;
  max: number;
  phrase: string;
  meaning: string;
}

export interface GradingTemplate {
  category: string;
  fields: GradingField[];
  lesionBands: GradingBand[];
  involvementBands: GradingBand[];
}

export interface GradingScore {
  kind: GradingFieldKind;
  field: string;
  value: number;
}

export interface DiagnosisGrading {
  id: string;
  diagnosisDescription: string;
  diagnosisCode: string | null;
  category: string | null;
  scores: GradingScore[];
  generatedText: string | null;
  severeByDefinition: boolean;
  assessedAt: string;
}

export interface GradedDiagnosisInput {
  diagnosisDescription: string;
  diagnosisCode?: string;
  category?: string;
  severeByDefinition?: boolean;
  scores: GradingScore[];
}

export interface SaveGradingsResult {
  gradings: DiagnosisGrading[];
  /** Every sentence joined — what the consultation writes into Examination. */
  examinationNote: string;
}

export async function getGradingTemplate(
  category: string,
): Promise<GradingTemplate> {
  return clientApi<GradingTemplate>(
    `/medical-masters/grading-templates/${encodeURIComponent(category)}`,
  );
}

export async function getAppointmentGradings(
  appointmentId: string,
): Promise<DiagnosisGrading[]> {
  return clientApi<DiagnosisGrading[]>(
    `/appointments/${appointmentId}/diagnosis-gradings`,
  );
}

export async function saveAppointmentGradings(
  appointmentId: string,
  diagnoses: GradedDiagnosisInput[],
): Promise<SaveGradingsResult> {
  return clientApi<SaveGradingsResult>(
    `/appointments/${appointmentId}/diagnosis-gradings`,
    { method: "PUT", body: JSON.stringify({ diagnoses }) },
  );
}
