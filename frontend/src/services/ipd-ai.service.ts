"use client";

import { clientApi } from "@/lib/client-api";
import type { IpdFrequency, IpdInstructionOrderType, OrderSafety } from "@/services/ipd-orders.service";

export type IpdAiUseCase =
  | "ipd_round_note"
  | "ipd_orders"
  | "ipd_nursing_note"
  | "ipd_handover"
  | "ipd_discharge_summary";

export interface AiMedicineCandidate {
  id: string;
  name: string;
  genericName: string | null;
  strength: string;
  dosageForm: string | null;
}

export interface AiMedicineMatch {
  status: "matched" | "ambiguous" | "unmatched";
  /** Set only when matched. */
  medicineId: string | null;
  confidence: number;
  candidates: AiMedicineCandidate[];
}

export interface AiMedicineLine {
  spokenName: string;
  strength: string;
  unclear: boolean;
  order: {
    doseAmount: number | null;
    doseUnit: string | null;
    route: string | null;
    frequency: IpdFrequency | null;
    durationDays: number | null;
    prnIndication: string;
    instructions: string;
  };
  match: AiMedicineMatch;
  /** Present only when the medicine matched. */
  safety: OrderSafety | null;
  problems: string[];
}

export interface AiInstructionLine {
  orderType: IpdInstructionOrderType;
  instruction: string;
}

export interface AiInvestigationLine {
  name: string;
  note: string;
  candidates: { id: string; name: string }[];
}

export interface AiOrdersResult {
  note?: { subjective: string; objective: string; assessment: string; plan: string };
  medicines: AiMedicineLine[];
  instructions: AiInstructionLine[];
  investigations: AiInvestigationLine[];
  warnings: string[];
}

export interface AiNursingResult {
  category: string;
  priority: string;
  note: string;
  warnings: string[];
}

export interface AiHandoverResult {
  situation: string;
  background: string;
  assessment: string;
  recommendation: string;
  warnings: string[];
}

export interface AiDischargeResult {
  finalDiagnosis: string;
  hospitalCourse: string;
  proceduresDone: string;
  conditionAtDischarge: "Improved" | "Stable" | "Guarded" | "Critical" | null;
  medicines: { name: string; dose: string; route: string; frequency: string; duration: string; instructions: string }[];
  followUp: string;
  instructions: string;
  redFlags: string;
  warnings: string[];
}

export interface IpdAiDraft<R = AiOrdersResult | AiNursingResult | AiHandoverResult | AiDischargeResult> {
  id: string;
  admissionId: string;
  useCase: IpdAiUseCase;
  status: "Draft" | "Accepted" | "Discarded";
  transcript: string;
  result: R;
  createdAt: string;
  createdByName: string;
}

export const ipdAiService = {
  /** One recording in, one draft out. Nothing is saved to the chart. */
  process: <R>(admissionId: string, useCase: IpdAiUseCase, audio: Blob, fileName: string) => {
    const formData = new FormData();
    formData.append("file", audio, fileName);
    return clientApi<IpdAiDraft<R>>(`/ipd/admissions/${admissionId}/ai/${useCase}/process`, {
      method: "POST",
      body: formData,
    });
  },

  discard: (draftId: string) =>
    clientApi<IpdAiDraft>(`/ipd/ai/drafts/${draftId}/discard`, { method: "POST" }),
};
