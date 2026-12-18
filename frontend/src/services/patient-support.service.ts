"use client";

import { clientApi, clientPaginatedApi } from "@/lib/client-api";

/**
 * The patient portal's channel to Klinivate support. Patient session only:
 * the backend reads the patient from the session and scopes every call to
 * their own requests; nothing here sends a clinic or requester.
 */

export type PatientSupportTicketStatus =
  | "open"
  | "in_progress"
  | "resolved"
  | "closed";

export type PatientSupportTicketCategory =
  | "technical"
  | "billing"
  | "general"
  | "feature_request";

export interface PatientSupportTicket {
  id: string;
  ticketNumber: string;
  subject: string;
  description: string;
  status: PatientSupportTicketStatus;
  category: PatientSupportTicketCategory;
  clinicName: string | null;
  messagesCount: number;
  /** The latest message is from support, so the patient has a reply to read. */
  awaitingPatient: boolean;
  lastMessageAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PatientSupportTicketMessage {
  id: string;
  message: string;
  fromSupport: boolean;
  authorLabel: string;
  createdAt: string;
}

export interface PatientSupportTicketDetail extends PatientSupportTicket {
  messages: PatientSupportTicketMessage[];
}

const BASE = "/patient-portal/support/tickets";

export async function listPatientSupportTickets(page = 1, limit = 5) {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
    sortBy: "updatedAt:DESC",
  });
  return clientPaginatedApi<PatientSupportTicket>(`${BASE}?${params}`);
}

export async function getPatientSupportTicket(id: string) {
  return clientApi<PatientSupportTicketDetail>(
    `${BASE}/${encodeURIComponent(id)}`,
  );
}

export async function createPatientSupportTicket(input: {
  subject: string;
  message: string;
}) {
  return clientApi<PatientSupportTicketDetail>(BASE, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function replyToPatientSupportTicket(id: string, message: string) {
  return clientApi<PatientSupportTicketDetail>(
    `${BASE}/${encodeURIComponent(id)}/messages`,
    { method: "POST", body: JSON.stringify({ message }) },
  );
}
