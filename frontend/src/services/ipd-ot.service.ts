"use client";

import { clientApi } from "@/lib/client-api";

export const OT_ROLES = ["Surgeon", "Assistant", "Anaesthetist", "ScrubNurse", "CirculatingNurse"] as const;
export type OtRole = (typeof OT_ROLES)[number];

export const OT_ROLE_LABELS: Record<OtRole, string> = {
  Surgeon: "Surgeon",
  Assistant: "Assistant",
  Anaesthetist: "Anaesthetist",
  ScrubNurse: "Scrub nurse",
  CirculatingNurse: "Circulating nurse",
};

export const OT_PRIORITIES = ["Elective", "Urgent", "Emergency"] as const;
export type OtPriority = (typeof OT_PRIORITIES)[number];
export type OtStatus = "Scheduled" | "InProgress" | "Completed" | "Cancelled";

export const OT_ANAESTHESIA_TYPES = ["General", "Spinal", "Epidural", "Regional", "Local", "Sedation", "None"] as const;
export type OtAnaesthesiaType = (typeof OT_ANAESTHESIA_TYPES)[number];

export type OtPhase = "preOp" | "signIn" | "timeOut" | "signOut";
export const OT_PHASES: OtPhase[] = ["preOp", "signIn", "timeOut", "signOut"];

export interface OtChecklistDefinition {
  label: string;
  items: { key: string; label: string }[];
}
export type OtChecklistDefinitions = Record<OtPhase, OtChecklistDefinition>;

export interface OtPhaseState {
  items: Record<string, boolean>;
  completedByUserId: string | null;
  completedAt: string | null;
}

export interface OtAnaesthesiaRecord {
  asaGrade?: number | null;
  agents?: string | null;
  airwayNotes?: string | null;
  complications?: string | null;
}

export interface OtIntraOpRecord {
  swabCountCorrect?: boolean | null;
  instrumentCountCorrect?: boolean | null;
  countDiscrepancyNote?: string | null;
  procedurePerformed?: string | null;
  findings?: string | null;
  specimens?: string | null;
  bloodLossMl?: number | null;
  implants?: { name: string; serialNumber?: string | null }[];
  complications?: string | null;
}

export interface OtTeamMember {
  userId: string;
  name: string;
  role: OtRole;
}

export interface OtCase {
  id: string;
  admissionId: string;
  admissionNumber: string;
  patientName: string;
  patientUhid: string | null;
  ward: string;
  bedNumber: string;
  roomId: string;
  roomName: string;
  procedureName: string;
  priority: OtPriority;
  status: OtStatus;
  scheduledStart: string;
  scheduledEnd: string;
  anaesthesiaType: OtAnaesthesiaType | null;
  notes: string | null;
  team: OtTeamMember[];
  checklists: Partial<Record<OtPhase, OtPhaseState>>;
  anaesthesiaRecord: OtAnaesthesiaRecord;
  intraOpRecord: OtIntraOpRecord;
  postOpInstructions: string | null;
  startedAt: string | null;
  endedAt: string | null;
  cancelReason: string | null;
  startProblem: string | null;
  completionProblem: string | null;
  chargesPosted: boolean;
}

export interface OtRoom {
  id: string;
  name: string;
  type: string;
  branchId: string | null;
}

export interface OtStaff {
  id: string;
  name: string;
  role: string;
}

export interface ScheduleOtPayload {
  roomId: string;
  procedureName: string;
  priority?: OtPriority;
  scheduledStart: string;
  scheduledEnd: string;
  anaesthesiaType?: OtAnaesthesiaType;
  notes?: string;
  team?: { role: OtRole; userId: string }[];
}

export interface OtChargeLine {
  description: string;
  qty: number;
  rate: number;
  gstPercent?: number;
}

const json = (body: unknown) => ({ method: "POST", body: JSON.stringify(body) });

export const ipdOtService = {
  checklists: () => clientApi<OtChecklistDefinitions>("/ipd/ot/checklists", { cache: "no-store" }),

  rooms: () => clientApi<OtRoom[]>("/ipd/ot/rooms", { cache: "no-store" }),

  staff: (branchId?: string) =>
    clientApi<OtStaff[]>(`/ipd/ot/staff${branchId ? `?branchId=${branchId}` : ""}`, { cache: "no-store" }),

  board: (date: string, roomId?: string) =>
    clientApi<OtCase[]>(`/ipd/ot/cases?date=${date}${roomId ? `&roomId=${roomId}` : ""}`, { cache: "no-store" }),

  forAdmission: (admissionId: string) =>
    clientApi<OtCase[]>(`/ipd/admissions/${admissionId}/ot-cases`, { cache: "no-store" }),

  get: (id: string) => clientApi<OtCase>(`/ipd/ot/cases/${id}`, { cache: "no-store" }),

  schedule: (admissionId: string, payload: ScheduleOtPayload) =>
    clientApi<OtCase>(`/ipd/admissions/${admissionId}/ot-cases`, json(payload)),

  update: (id: string, payload: Partial<ScheduleOtPayload>) =>
    clientApi<OtCase>(`/ipd/ot/cases/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),

  cancel: (id: string, reason: string) => clientApi<OtCase>(`/ipd/ot/cases/${id}/cancel`, json({ reason })),

  saveChecklist: (id: string, phase: OtPhase, items: Record<string, boolean>) =>
    clientApi<OtCase>(`/ipd/ot/cases/${id}/checklists/${phase}`, {
      method: "PUT",
      body: JSON.stringify({ items }),
    }),

  saveAnaesthesia: (id: string, payload: OtAnaesthesiaRecord & { anaesthesiaType?: OtAnaesthesiaType }) =>
    clientApi<OtCase>(`/ipd/ot/cases/${id}/anaesthesia`, { method: "PUT", body: JSON.stringify(payload) }),

  saveIntraOp: (id: string, payload: OtIntraOpRecord) =>
    clientApi<OtCase>(`/ipd/ot/cases/${id}/intra-op`, { method: "PUT", body: JSON.stringify(payload) }),

  start: (id: string) => clientApi<OtCase>(`/ipd/ot/cases/${id}/start`, { method: "POST" }),

  complete: (id: string, payload: { postOpInstructions?: string; charges?: OtChargeLine[] }) =>
    clientApi<OtCase>(`/ipd/ot/cases/${id}/complete`, json(payload)),
};
