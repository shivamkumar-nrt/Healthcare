"use client";

import { clientApi } from "@/lib/client-api";

export type QuotationDiscountType = "percent" | "fixed";
export type QuotationShareChannel = "whatsapp" | "email" | "pdf" | "print";

export interface QuotationShareEntry {
  channel: QuotationShareChannel;
  at: string;
  sharedByUserId: string | null;
}

export interface QuotationItem {
  procedureId: string | null;
  procedureName: string;
  category: string;
  sittings: number;
  gapDays: number;
  costPerSitting: number;
  discountType: QuotationDiscountType;
  discountValue: number;
  discountReason: string | null;
  gstPercent: number;
  gross: number;
  discount: number;
  taxable: number;
  gst: number;
  final: number;
}

export interface Quotation {
  id: string;
  patientId: string;
  quotationNumber: string;
  version: number;
  status: string;
  validUntil: string | null;
  items: QuotationItem[];
  subtotal: number;
  totalDiscount: number;
  taxable: number;
  gstAmount: number;
  finalPayable: number;
  amountPaid: number;
  balance: number;
  notes: string | null;
  shareLog: QuotationShareEntry[];
  createdAt: string;
}

export interface CreateQuotationItemInput {
  procedureName: string;
  category: string;
  sittings: number;
  costPerSitting: number;
  discountType: QuotationDiscountType;
  discountValue: number;
  gstPercent: number;
  gapDays?: number;
  discountReason?: string;
}

export interface CreateQuotationInput {
  patientId: string;
  validityPreset?: string;
  amountPaid?: number;
  notes?: string;
  items: CreateQuotationItemInput[];
}

export const quotationService = {
  listForPatient: (patientId: string) =>
    clientApi<Quotation[]>(`/quotations?patientId=${patientId}`, {
      cache: "no-store",
    }),

  create: (input: CreateQuotationInput) =>
    clientApi<Quotation>("/quotations", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  approve: (id: string) =>
    clientApi<Quotation>(`/quotations/${id}/approve`, { method: "POST" }),

  accept: (id: string) =>
    clientApi<Quotation>(`/quotations/${id}/accept`, { method: "POST" }),

  convertToPackage: (id: string) =>
    clientApi<Quotation>(`/quotations/${id}/convert-to-package`, {
      method: "POST",
    }),

  share: (id: string, channel: QuotationShareChannel) =>
    clientApi<Quotation>(`/quotations/${id}/share`, {
      method: "POST",
      body: JSON.stringify({ channel }),
    }),
};
