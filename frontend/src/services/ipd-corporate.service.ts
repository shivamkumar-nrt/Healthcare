"use client";

import { clientApi } from "@/lib/client-api";

/** BR-10.5: who the patient is to the employee; mirrors the server. */
export const CORPORATE_RELATIONS = ["Self", "Spouse", "Child", "Parent", "Other"] as const;
export type CorporateRelation = (typeof CORPORATE_RELATIONS)[number];

export interface Corporate {
  id: string;
  code: string;
  name: string;
  gstin: string | null;
  billingAddress: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  creditDays: number;
  isActive: boolean;
  timesUsed: number;
  /** Still owed by the company on issued bills. */
  outstanding: number;
}

export interface Sponsor {
  id: string;
  corporateId: string;
  corporateName: string;
  corporateGstin: string | null;
  billingAddress: string | null;
  creditDays: number;
  employeeId: string;
  employeeName: string | null;
  relation: string;
  authorisationRef: string | null;
  coverLimit: number | null;
  status: "Active" | "Removed";
  linkedByName: string;
  linkedAt: string;
  removedByName: string | null;
  removedAt: string | null;
  removeReason: string | null;
}

export interface AdmissionSponsorState {
  active: Sponsor | null;
  billedToCompany: number;
  limitLeft: number | null;
  companyDue: number;
  canChange: boolean;
  lockedReason: string | null;
  history: Sponsor[];
}

export interface Receivable {
  billId: string;
  billNumber: string;
  billType: string;
  admissionId: string;
  admissionNumber: string;
  patientName: string;
  corporateId: string;
  corporateName: string;
  employeeId: string | null;
  authorisationRef: string | null;
  issuedAt: string;
  dueDate: string;
  corporateShare: number;
  paid: number;
  due: number;
  daysOverdue: number;
}

export interface Receivables {
  rows: Receivable[];
  totalDue: number;
  overdueDue: number;
}

export interface UpsertCorporatePayload {
  id?: string;
  code: string;
  name: string;
  gstin?: string;
  billingAddress?: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  creditDays?: number;
  isActive?: boolean;
}

export interface LinkCorporatePayload {
  corporateId: string;
  employeeId: string;
  relation: CorporateRelation;
  employeeName?: string;
  authorisationRef?: string;
  coverLimit?: number;
}

export const ipdCorporateService = {
  list: (all = false) =>
    clientApi<Corporate[]>(`/ipd/billing/corporates${all ? "?all=true" : ""}`, { cache: "no-store" }),

  upsert: (payload: UpsertCorporatePayload) =>
    clientApi<Corporate>("/ipd/billing/corporates", { method: "PUT", body: JSON.stringify(payload) }),

  retire: (id: string) =>
    clientApi<Corporate>(`/ipd/billing/corporates/${id}/retire`, { method: "POST" }),

  receivables: (corporateId?: string) =>
    clientApi<Receivables>(
      `/ipd/billing/receivables/corporate${corporateId ? `?corporateId=${encodeURIComponent(corporateId)}` : ""}`,
      { cache: "no-store" },
    ),

  forAdmission: (admissionId: string) =>
    clientApi<AdmissionSponsorState>(`/ipd/admissions/${admissionId}/corporate`, { cache: "no-store" }),

  link: (admissionId: string, payload: LinkCorporatePayload) =>
    clientApi<AdmissionSponsorState>(`/ipd/admissions/${admissionId}/corporate`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  unlink: (admissionId: string, reason: string) =>
    clientApi<AdmissionSponsorState>(`/ipd/admissions/${admissionId}/corporate/remove`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
};
