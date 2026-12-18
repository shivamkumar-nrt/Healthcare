"use client";

import { clientApi } from "@/lib/client-api";

export const MANUAL_CHARGE_TYPES = ["Procedure", "Lab", "Radiology", "Pharmacy", "Consumable", "Other"] as const;
export const PAYMENT_METHODS = ["Cash", "Card", "UPI", "Bank transfer", "Cheque"] as const;

export interface ChargeLine {
  id: string;
  chargeType: string;
  description: string;
  qty: number;
  rate: number;
  gstPercent: number;
  amount: number;
  taxAmount: number;
  total: number;
  serviceDate: string;
  status: "Posted" | "Billed";
  billNumber: string | null;
  isReversal: boolean;
  isReversed: boolean;
  isManual: boolean;
  postedByName: string;
  postedAt: string;
  note: string | null;
}

export interface DepositLine {
  id: string;
  kind: "Deposit" | "Refund";
  amount: number;
  method: string;
  reference: string | null;
  receiptNumber: string;
  receivedByName: string;
  receivedAt: string;
  note: string | null;
}

export interface PaymentLine {
  id: string;
  billId: string;
  amount: number;
  method: string;
  reference: string | null;
  receiptNumber: string;
  receivedByName: string;
  receivedAt: string;
  /** BR-10.5: who paid it. */
  payer: BillPayer;
}

/** BR-10.5: a bill is the patient's own, or addressed to a company and shared. */
export type BillPayer = "Patient" | "Corporate";

export interface BillSummary {
  id: string;
  billNumber: string;
  billType: "Interim" | "Final";
  periodFrom: string;
  periodTo: string;
  subtotal: number;
  taxTotal: number;
  discountAmount: number;
  discountReason: string | null;
  discountApprovedByName: string | null;
  netAmount: number;
  paid: number;
  due: number;
  paymentStatus: "Unpaid" | "Part paid" | "Paid";
  status: "Issued" | "Cancelled";
  issuedByName: string;
  issuedAt: string;
  cancelReason: string | null;
  payerType: BillPayer;
  billToName: string | null;
  billToGstin: string | null;
  billToAddress: string | null;
  employeeId: string | null;
  authorisationRef: string | null;
  corporateShare: number;
  patientShare: number;
  corporatePaid: number;
  patientPaid: number;
  corporateDue: number;
  patientDue: number;
  corporateDueDate: string | null;
}

export interface BillDetail extends BillSummary {
  lines: ChargeLine[];
  payments: PaymentLine[];
  patientName: string;
  patientUhid: string | null;
  admissionNumber: string;
  ward: string;
  bedNumber: string;
  admittedOn: string;
  dischargedOn: string | null;
  doctorName: string;
}

export interface BillingSummary {
  charges: ChargeLine[];
  byType: { chargeType: string; total: number; lines: number }[];
  chargesTotal: number;
  unbilledTotal: number;
  deposits: DepositLine[];
  depositBalance: number;
  bills: BillSummary[];
  billsDue: number;
  /** What the patient owes; a company's share of issued bills is not in it. */
  balance: number;
  /** Still owed by the sponsoring company on issued bills. */
  corporateDue: number;
  sponsorName: string | null;
  warnings: string[];
}

export interface Tariff {
  id: string;
  chargeType: "DoctorVisit" | "Nursing";
  doctorId: string | null;
  doctorName: string | null;
  ratePerDay: number;
  gstPercent: number;
}

export interface AddChargePayload {
  chargeType: (typeof MANUAL_CHARGE_TYPES)[number];
  description: string;
  qty: number;
  rate: number;
  gstPercent?: number;
  serviceDate?: string;
  note?: string;
}

export interface MoneyPayload {
  amount: number;
  method: string;
  reference?: string;
  note?: string;
}

export const ipdBillingService = {
  summary: (admissionId: string) =>
    clientApi<BillingSummary>(`/ipd/admissions/${admissionId}/billing`, { cache: "no-store" }),

  addCharge: (admissionId: string, payload: AddChargePayload) =>
    clientApi<ChargeLine>(`/ipd/admissions/${admissionId}/charges`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  reverseCharge: (id: string, reason: string) =>
    clientApi<ChargeLine>(`/ipd/charges/${id}/reverse`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  takeDeposit: (admissionId: string, payload: MoneyPayload) =>
    clientApi<DepositLine>(`/ipd/admissions/${admissionId}/deposits`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  refundDeposit: (admissionId: string, payload: MoneyPayload & { note: string }) =>
    clientApi<DepositLine>(`/ipd/admissions/${admissionId}/deposits/refund`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  issueBill: (
    admissionId: string,
    billType: "Interim" | "Final",
    discount?: { discountAmount: number; discountReason: string },
  ) =>
    clientApi<BillSummary>(
      `/ipd/admissions/${admissionId}/bills${discount ? "/discounted" : ""}`,
      { method: "POST", body: JSON.stringify({ billType, ...discount }) },
    ),

  getBill: (id: string) => clientApi<BillDetail>(`/ipd/bills/${id}`, { cache: "no-store" }),

  cancelBill: (id: string, reason: string) =>
    clientApi<BillSummary>(`/ipd/bills/${id}/cancel`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  payBill: (id: string, payload: MoneyPayload & { payer?: BillPayer }) =>
    clientApi<PaymentLine>(`/ipd/bills/${id}/payments`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  tariffs: () => clientApi<Tariff[]>("/ipd/billing/tariffs", { cache: "no-store" }),

  setTariff: (payload: {
    chargeType: "DoctorVisit" | "Nursing";
    doctorId?: string;
    ratePerDay: number;
    gstPercent?: number;
  }) =>
    clientApi<Tariff>("/ipd/billing/tariffs", { method: "PUT", body: JSON.stringify(payload) }),

  removeTariff: (id: string) => clientApi<null>(`/ipd/billing/tariffs/${id}`, { method: "DELETE" }),
};
