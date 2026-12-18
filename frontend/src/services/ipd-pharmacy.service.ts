"use client";

import { clientApi } from "@/lib/client-api";

export interface IssueQueueRow {
  orderId: string;
  admissionId: string;
  patientName: string;
  patientUhid: string | null;
  ward: string;
  bedNumber: string;
  medicineId: string;
  medicineName: string;
  doseText: string;
  frequency: string;
  durationDays: number | null;
  isPrn: boolean;
  isHighAlert: boolean;
  isControlled: boolean;
  orderedAt: string;
  issuedQty: number;
  lastIssuedAt: string | null;
  dosesGiven: number;
}

export interface PharmacyOption {
  id: string;
  name: string;
  code: string;
}

export interface WardIssue {
  id: string;
  issueNumber: string;
  orderId: string;
  medicineName: string;
  qty: number;
  amount: number;
  taxAmount: number;
  total: number;
  batches: { batchNo: string; expiryDate: string; qty: number; unitPrice: number }[];
  issuedByName: string;
  issuedAt: string;
  status: "Issued" | "Voided";
  voidReason: string | null;
  note: string | null;
}

export const ipdPharmacyService = {
  queue: () => clientApi<IssueQueueRow[]>("/ipd/pharmacy/queue", { cache: "no-store" }),

  locations: () => clientApi<PharmacyOption[]>("/ipd/pharmacy/locations", { cache: "no-store" }),

  issue: (orderId: string, payload: { pharmacyId: string; qty: number; note?: string }) =>
    clientApi<WardIssue>(`/ipd/orders/${orderId}/issues`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  voidIssue: (id: string, reason: string) =>
    clientApi<WardIssue>(`/ipd/issues/${id}/void`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  forAdmission: (admissionId: string) =>
    clientApi<WardIssue[]>(`/ipd/admissions/${admissionId}/ward-issues`, { cache: "no-store" }),
};
