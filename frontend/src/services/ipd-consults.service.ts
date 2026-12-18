"use client";

import { clientApi } from "@/lib/client-api";

/** Cross consultation (BR-05.4): the ward asks, the specialty answers. */

export const CONSULT_URGENCIES = ["Routine", "Urgent", "Emergency"] as const;
export type ConsultUrgency = (typeof CONSULT_URGENCIES)[number];

export const CONSULT_STATUSES = [
  "Pending",
  "Accepted",
  "Completed",
  "Declined",
  "Cancelled",
] as const;
export type ConsultStatus = (typeof CONSULT_STATUSES)[number];

export interface ConsultRequest {
  id: string;
  admissionId: string;
  admissionNumber: string;
  patientId: string;
  patientName: string;
  wardName: string | null;
  bedNumber: string | null;
  departmentId: string | null;
  departmentName: string | null;
  doctorId: string | null;
  doctorName: string | null;
  urgency: ConsultUrgency;
  reason: string;
  status: ConsultStatus;
  requestedByUserId: string;
  requestedByName: string;
  requestedAt: string;
  dueAt: string;
  waitingMinutes: number;
  isOverdue: boolean;
  acceptedAt: string | null;
  respondedByUserId: string | null;
  respondedByName: string | null;
  respondedAt: string | null;
  responseNote: string | null;
  visitId: string | null;
  clinicalNoteId: string | null;
  /** The signed-in user may accept, decline or complete it. */
  canRespond: boolean;
  /** The signed-in user asked for it, and may withdraw it. */
  isMine: boolean;
}

export interface RaiseConsultPayload {
  departmentId?: string;
  doctorId?: string;
  urgency: ConsultUrgency;
  reason: string;
}

export type ConsultQueueScope = "mine" | "raised" | "all";

export const ipdConsultsService = {
  listForAdmission: (admissionId: string) =>
    clientApi<ConsultRequest[]>(`/ipd/admissions/${admissionId}/consults`, {
      cache: "no-store",
    }),

  raise: (admissionId: string, payload: RaiseConsultPayload) =>
    clientApi<ConsultRequest>(`/ipd/admissions/${admissionId}/consults`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  queue: (scope: ConsultQueueScope = "mine", status?: ConsultStatus) => {
    const params = new URLSearchParams({ scope });
    if (status) params.set("status", status);
    return clientApi<ConsultRequest[]>(`/ipd/consults?${params.toString()}`, {
      cache: "no-store",
    });
  },

  accept: (id: string) =>
    clientApi<ConsultRequest>(`/ipd/consults/${id}/accept`, { method: "POST" }),

  decline: (id: string, reason: string) =>
    clientApi<ConsultRequest>(`/ipd/consults/${id}/decline`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  complete: (id: string, clinicalNoteId: string, visitId?: string) =>
    clientApi<ConsultRequest>(`/ipd/consults/${id}/complete`, {
      method: "POST",
      body: JSON.stringify(visitId ? { clinicalNoteId, visitId } : { clinicalNoteId }),
    }),

  cancel: (id: string, reason: string) =>
    clientApi<ConsultRequest>(`/ipd/consults/${id}/cancel`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
};
