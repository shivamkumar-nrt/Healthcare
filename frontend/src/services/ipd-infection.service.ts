"use client";

import { clientApi } from "@/lib/client-api";

/** Infection control and HAI surveillance (BRD 6.18); mirrors `ipd-infection.ts` on the server. */

export const ISOLATION_PRECAUTIONS = ["Contact", "Droplet", "Airborne", "Protective"] as const;
export type IsolationPrecaution = (typeof ISOLATION_PRECAUTIONS)[number];

export const INFECTION_TYPES = ["CAUTI", "CLABSI", "VAP", "SSI", "CDI", "MRSA", "Other"] as const;
export type InfectionType = (typeof INFECTION_TYPES)[number];

export type InfectionCaseStatus = "Suspected" | "Confirmed" | "Ruled out";
export type Acquisition = "Hospital" | "Present on admission";
export type AntibioticGroup = "Access" | "Watch" | "Reserve" | "Unclassified";

export interface IsolationRecord {
  id: string;
  admissionId: string;
  precaution: IsolationPrecaution;
  guidance: string;
  organism: string | null;
  reason: string;
  startedByName: string;
  startedAt: string;
  endedByName: string | null;
  endedAt: string | null;
  endReason: string | null;
  active: boolean;
}

export interface ActiveIsolation extends IsolationRecord {
  patientName: string;
  admissionNumber: string;
  wardName: string | null;
  bedNumber: string | null;
}

export interface InfectionCase {
  id: string;
  admissionId: string;
  patientName: string;
  admissionNumber: string;
  infectionType: InfectionType;
  typeLabel: string;
  organism: string | null;
  onsetDate: string;
  stayDay: number;
  acquisition: Acquisition;
  wardName: string | null;
  bedNumber: string | null;
  notes: string | null;
  status: InfectionCaseStatus;
  reportedByName: string;
  reportedAt: string;
  reviewedByName: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
}

export interface AdmissionInfection {
  active: IsolationRecord[];
  history: IsolationRecord[];
  cases: InfectionCase[];
  canChange: boolean;
  admissionDate: string;
  today: string;
}

export interface InfectionCluster {
  wardId: string;
  wardName: string;
  label: string;
  caseIds: string[];
  firstOnset: string;
  lastOnset: string;
  active: boolean;
}

export interface WardSurveillance {
  wardId: string | null;
  wardName: string;
  patientDays: number;
  hospitalAcquired: number;
  confirmed: number;
  presentOnAdmission: number;
  haiPer1000PatientDays: number | null;
}

export interface Surveillance {
  from: string;
  to: string;
  windowDays: number;
  minCases: number;
  totals: {
    reported: number;
    suspected: number;
    confirmed: number;
    ruledOut: number;
    hospitalAcquired: number;
    presentOnAdmission: number;
    patientDays: number;
    haiPer1000PatientDays: number | null;
  };
  byType: { infectionType: InfectionType; label: string; hospitalAcquired: number; total: number }[];
  wards: WardSurveillance[];
  clusters: InfectionCluster[];
  cases: InfectionCase[];
}

export interface WardStewardship {
  wardId: string | null;
  wardName: string;
  patientDays: number;
  patientsOnAntibiotics: number;
  doses: number;
  daysOfTherapy: number;
  dotPer1000PatientDays: number | null;
  byGroup: Record<AntibioticGroup, number>;
  accessPercent: number | null;
}

export interface Stewardship {
  from: string;
  to: string;
  accessTargetPercent: number;
  totals: WardStewardship;
  wards: WardStewardship[];
  antibiotics: { name: string; group: AntibioticGroup; daysOfTherapy: number; doses: number; patients: number }[];
}

export interface StartIsolationPayload {
  precaution: IsolationPrecaution;
  organism?: string;
  reason: string;
}

export interface ReportCasePayload {
  infectionType: InfectionType;
  otherType?: string;
  organism?: string;
  onsetDate: string;
  notes?: string;
}

export interface InfectionReportParams {
  from: string;
  to: string;
  windowDays?: number;
  minCases?: number;
}

const reportQuery = (params: InfectionReportParams) => {
  const query = new URLSearchParams({ from: params.from, to: params.to });
  if (params.windowDays) query.set("windowDays", String(params.windowDays));
  if (params.minCases) query.set("minCases", String(params.minCases));
  return query.toString();
};

export const ipdInfectionService = {
  forAdmission: (admissionId: string) =>
    clientApi<AdmissionInfection>(`/ipd/admissions/${admissionId}/infection`, { cache: "no-store" }),

  startIsolation: (admissionId: string, payload: StartIsolationPayload) =>
    clientApi<IsolationRecord>(`/ipd/admissions/${admissionId}/isolation`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  endIsolation: (id: string, reason: string) =>
    clientApi<IsolationRecord>(`/ipd/isolation/${id}/end`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  activeIsolation: () => clientApi<ActiveIsolation[]>("/ipd/isolation", { cache: "no-store" }),

  reportCase: (admissionId: string, payload: ReportCasePayload) =>
    clientApi<InfectionCase>(`/ipd/admissions/${admissionId}/infection-cases`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  reviewCase: (id: string, payload: { status: "Confirmed" | "Ruled out"; note?: string }) =>
    clientApi<InfectionCase>(`/ipd/infection-cases/${id}/review`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  surveillance: (params: InfectionReportParams) =>
    clientApi<Surveillance>(`/ipd/infection-control/surveillance?${reportQuery(params)}`, { cache: "no-store" }),

  stewardship: (params: InfectionReportParams) =>
    clientApi<Stewardship>(`/ipd/infection-control/stewardship?${reportQuery(params)}`, { cache: "no-store" }),
};
