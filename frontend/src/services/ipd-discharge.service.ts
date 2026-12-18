"use client";

import { clientApi } from "@/lib/client-api";

export const DISCHARGE_CONDITIONS = ["Improved", "Stable", "Guarded", "Critical"] as const;
export type DischargeCondition = (typeof DISCHARGE_CONDITIONS)[number];

export interface DischargeMedicine {
  name: string;
  dose: string;
  route: string;
  frequency: string;
  duration: string;
  instructions: string;
}

export interface DischargeAddendum {
  id: string;
  authorName: string;
  text: string;
  createdAt: string;
}

export interface DischargeSummary {
  id: string;
  finalDiagnosis: string | null;
  hospitalCourse: string | null;
  proceduresDone: string | null;
  conditionAtDischarge: DischargeCondition | null;
  dischargeMedications: DischargeMedicine[];
  followUp: string | null;
  instructions: string | null;
  redFlags: string | null;
  status: "Draft" | "Signed";
  authorName: string;
  signedByName: string | null;
  signedAt: string | null;
  addenda: DischargeAddendum[];
}

export interface Clearance {
  key: string;
  label: string;
  status: "clear" | "blocked" | "info";
  blocking: boolean;
  detail: string;
}

export interface DischargeWorkflow {
  admissionStatus: string;
  summary: DischargeSummary | null;
  clearances: Clearance[];
  ready: boolean;
  ordersToStop: number;
}

export interface DischargeDraft {
  finalDiagnosis: string;
  hospitalCourse: string;
  dischargeMedications: DischargeMedicine[];
}

export type SaveDischargeSummaryPayload = Partial<
  Pick<
    DischargeSummary,
    | "finalDiagnosis"
    | "hospitalCourse"
    | "proceduresDone"
    | "conditionAtDischarge"
    | "dischargeMedications"
    | "followUp"
    | "instructions"
    | "redFlags"
  >
> & {
  /** The AI scribe draft this was dictated in. */
  aiDraftId?: string;
};

export type DischargeOutcomeKind = "Discharged" | "LAMA" | "Transferred" | "Expired";

/** The certificate that says the stay is paid for. Only issued when it is. */
export interface ClearanceCertificate {
  certificateNumber: string;
  issuedAt: string;
  issuedByName: string;
  admissionNumber: string;
  patientName: string;
  patientNumber: string;
  admittedOn: string;
  dischargedOn: string | null;
  outcome: string;
  ward: string;
  bed: string;
  doctorName: string;
  billNumber: string | null;
  billedAmount: number;
  paidAmount: number;
  depositHeld: number;
  settled: boolean;
}

export interface FollowUpAppointment {
  id: string;
  tokenNumber: string | null;
  appointmentDate: string;
  startTime: string;
  doctorName: string;
  departmentName: string;
  status: string;
}

export interface BookFollowUpPayload {
  appointmentDate: string;
  startTime: string;
  doctorId?: string;
  departmentId?: string;
  reason?: string;
}

export const ipdDischargeService = {
  workflow: (admissionId: string, outcome: DischargeOutcomeKind = "Discharged") =>
    clientApi<DischargeWorkflow>(`/ipd/admissions/${admissionId}/discharge?outcome=${outcome}`, {
      cache: "no-store",
    }),

  draft: (admissionId: string) =>
    clientApi<DischargeDraft>(`/ipd/admissions/${admissionId}/discharge/draft`, {
      cache: "no-store",
    }),

  save: (admissionId: string, payload: SaveDischargeSummaryPayload) =>
    clientApi<DischargeSummary>(`/ipd/admissions/${admissionId}/discharge/summary`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  sign: (admissionId: string) =>
    clientApi<DischargeSummary>(`/ipd/admissions/${admissionId}/discharge/summary/sign`, {
      method: "POST",
    }),

  addAddendum: (admissionId: string, text: string) =>
    clientApi<DischargeSummary>(`/ipd/admissions/${admissionId}/discharge/summary/addenda`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }),

  clearanceCertificate: (admissionId: string) =>
    clientApi<ClearanceCertificate>(
      `/ipd/admissions/${admissionId}/discharge/clearance-certificate`,
      { cache: "no-store" },
    ),

  bookFollowUp: (admissionId: string, payload: BookFollowUpPayload) =>
    clientApi<FollowUpAppointment>(`/ipd/admissions/${admissionId}/discharge/follow-up`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
