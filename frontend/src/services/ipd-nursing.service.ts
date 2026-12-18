"use client";

import { clientApi } from "@/lib/client-api";

export const IPD_INTAKE_TYPES = ["Oral", "IV fluid", "Blood product", "Tube feed", "Other"] as const;
export const IPD_OUTPUT_TYPES = ["Urine", "Drain", "Vomit", "Stool", "Blood loss", "Other"] as const;
export type NursingShift = "Morning" | "Evening" | "Night";

export interface IoEntry {
  id: string;
  kind: "Intake" | "Output";
  type: string;
  amountMl: number;
  recordedAt: string;
  shift: NursingShift;
  recordedByName: string;
  note: string | null;
}

export interface IoBalance {
  intakeMl: number;
  outputMl: number;
  balanceMl: number;
}

export interface IoChart {
  entries: IoEntry[];
  last24h: IoBalance;
  byShift: (IoBalance & { shift: NursingShift })[];
}

export interface CarePlan {
  id: string;
  admissionId: string;
  problem: string;
  goal: string;
  interventions: string;
  status: "Active" | "Resolved";
  reviewDue: string | null;
  isReviewOverdue: boolean;
  createdByName: string;
  createdAt: string;
  resolvedByName: string | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
}

export interface Handover {
  id: string;
  admissionId: string;
  shift: NursingShift;
  fromName: string;
  situation: string;
  background: string | null;
  assessment: string | null;
  recommendation: string | null;
  handedOverAt: string;
  acknowledgedByName: string | null;
  acknowledgedAt: string | null;
}

export interface HandoverDraft {
  shift: NursingShift;
  situation: string;
  background: string;
  assessment: string;
  recommendation: string;
}

export interface WorklistRow {
  admissionId: string;
  patientName: string;
  patientUhid: string | null;
  ward: string;
  bedNumber: string;
  newsScore: number | null;
  newsBand: string | null;
  lastVitalsAt: string | null;
  vitalsDueAt: string | null;
  vitalsStatus: "none" | "overdue" | "due-soon" | "ok";
  vitalsEveryMinutes: number | null;
  overdueDoses: number;
  dueSoonDoses: number;
  unacknowledgedAlerts: number;
  handoverPending: boolean;
  carePlansOverdue: number;
  /** Isolation precautions in place now (BR-18.2); empty when none. */
  isolation?: string[];
}

export interface CarePlanPayload {
  problem: string;
  goal: string;
  interventions: string;
  reviewDue?: string;
}

export const ipdNursingService = {
  worklist: () => clientApi<WorklistRow[]>("/ipd/nursing/worklist", { cache: "no-store" }),

  listIo: (admissionId: string) =>
    clientApi<IoChart>(`/ipd/admissions/${admissionId}/intake-output`, { cache: "no-store" }),

  recordIo: (
    admissionId: string,
    payload: { kind: "Intake" | "Output"; type: string; amountMl: number; note?: string },
  ) =>
    clientApi<IoEntry>(`/ipd/admissions/${admissionId}/intake-output`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listCarePlans: (admissionId: string) =>
    clientApi<CarePlan[]>(`/ipd/admissions/${admissionId}/care-plans`, { cache: "no-store" }),

  createCarePlan: (admissionId: string, payload: CarePlanPayload) =>
    clientApi<CarePlan>(`/ipd/admissions/${admissionId}/care-plans`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateCarePlan: (id: string, payload: Partial<CarePlanPayload>) =>
    clientApi<CarePlan>(`/ipd/care-plans/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),

  resolveCarePlan: (id: string, resolutionNote?: string) =>
    clientApi<CarePlan>(`/ipd/care-plans/${id}/resolve`, {
      method: "POST",
      body: JSON.stringify({ resolutionNote }),
    }),

  listHandovers: (admissionId: string) =>
    clientApi<Handover[]>(`/ipd/admissions/${admissionId}/handovers`, { cache: "no-store" }),

  handoverDraft: (admissionId: string) =>
    clientApi<HandoverDraft>(`/ipd/admissions/${admissionId}/handovers/draft`, { cache: "no-store" }),

  createHandover: (
    admissionId: string,
    payload: {
      situation: string;
      background?: string;
      assessment?: string;
      recommendation?: string;
      /** The AI scribe draft this was dictated in. */
      aiDraftId?: string;
    },
  ) =>
    clientApi<Handover>(`/ipd/admissions/${admissionId}/handovers`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  acknowledgeHandover: (id: string) =>
    clientApi<Handover>(`/ipd/handovers/${id}/acknowledge`, { method: "POST" }),

  acknowledgeNote: (id: string) =>
    clientApi<{ id: string; acknowledgedAt: string }>(`/ipd/nursing-notes/${id}/acknowledge`, {
      method: "POST",
    }),

  setVitalsFrequency: (admissionId: string, everyMinutes: number | null) =>
    clientApi<{ vitalsEveryMinutes: number | null }>(`/ipd/admissions/${admissionId}/vitals-frequency`, {
      method: "PATCH",
      body: JSON.stringify({ everyMinutes }),
    }),
};
