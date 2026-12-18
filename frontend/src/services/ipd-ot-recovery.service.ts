"use client";

import { clientApi } from "@/lib/client-api";

/** BR-08.4: the recovery room (PACU) after a surgery. */

export type RecoveryStatus = "InRecovery" | "Discharged";
export const RECOVERY_DESTINATIONS = ["Ward", "HDU", "ICU"] as const;
export type RecoveryDestination = (typeof RECOVERY_DESTINATIONS)[number];

export interface RecoveryObservation {
  id: string;
  recordedAt: string;
  recordedByUserId: string;
  recordedByName: string;
  systolic: number | null;
  diastolic: number | null;
  pulse: number | null;
  spo2: number | null;
  respiratoryRate: number | null;
  temperature: number | null;
  painScore: number | null;
  nausea: boolean;
  activity: number;
  respiration: number;
  circulation: number;
  consciousness: number;
  oxygenation: number;
  aldreteScore: number;
  notes: string | null;
}

export interface RecoveryStay {
  id: string;
  caseId: string;
  admissionId: string;
  admissionNumber: string;
  patientName: string;
  patientUhid: string | null;
  procedureName: string;
  status: RecoveryStatus;
  arrivedAt: string;
  receivedByName: string;
  arrivalNote: string | null;
  dischargedAt: string | null;
  dischargedByName: string | null;
  destination: RecoveryDestination | null;
  dischargeAldrete: number | null;
  overrideReason: string | null;
  handoverNote: string | null;
  minutesInRecovery: number;
  latestAldrete: number | null;
  meetsDischargeCriteria: boolean;
  nextObservationDue: string | null;
  observationOverdue: boolean;
  observations: RecoveryObservation[];
}

export interface RecoveryObservationPayload {
  recordedAt?: string;
  systolic?: number;
  diastolic?: number;
  pulse?: number;
  spo2?: number;
  respiratoryRate?: number;
  temperature?: number;
  painScore?: number;
  nausea?: boolean;
  activity: number;
  respiration: number;
  circulation: number;
  consciousness: number;
  oxygenation: number;
  notes?: string;
}

export interface RecoveryDischargePayload {
  destination: RecoveryDestination;
  handoverNote?: string;
  overrideReason?: string;
}

const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body) });

export const ipdOtRecoveryService = {
  board: (status: RecoveryStatus = "InRecovery") =>
    clientApi<RecoveryStay[]>(`/ipd/ot/recoveries?status=${status}`, { cache: "no-store" }),

  forCase: (caseId: string) =>
    clientApi<RecoveryStay | null>(`/ipd/ot/cases/${caseId}/recovery`, { cache: "no-store" }),

  receive: (caseId: string, payload: { arrivedAt?: string; arrivalNote?: string } = {}) =>
    clientApi<RecoveryStay>(`/ipd/ot/cases/${caseId}/recovery`, post(payload)),

  observe: (recoveryId: string, payload: RecoveryObservationPayload) =>
    clientApi<RecoveryStay>(`/ipd/ot/recoveries/${recoveryId}/observations`, post(payload)),

  discharge: (recoveryId: string, payload: RecoveryDischargePayload) =>
    clientApi<RecoveryStay>(`/ipd/ot/recoveries/${recoveryId}/discharge`, post(payload)),
};
