"use client";

import { clientApi } from "@/lib/client-api";

/**
 * The insurance position on one admission (BR-10.4).
 *
 * The types are written out here rather than taken from the generated OpenAPI
 * types, as `ipd-billing.service.ts` does, because the committed
 * `openapi.generated.ts` is merged by hand and would not carry these yet.
 */

export interface AdmissionPolicy {
  id: string;
  insurerName: string;
  tpaName: string | null;
  memberId: string;
  policyNumber: string;
  claimTypeName: string;
  verificationStatus: string;
}

export type InsuranceDocumentKind =
  | "pre-authorization"
  | "cashless-claim"
  | "reimbursement-claim"
  | "discharge-authorization";

export interface AdmissionInsuranceDocument {
  id: string;
  kind: InsuranceDocumentKind;
  reference: string;
  status: string;
  requestedAmount: number;
  approvedAmount: number | null;
  settledAmount: number | null;
  submittedAt: string | null;
  decisionAt: string | null;
  remarks: string | null;
}

export interface CoveragePosition {
  requested: number;
  approved: number;
  settled: number;
  pending: number;
  rejected: number;
  expired: number;
}

export interface LiabilitySplit {
  chargesTotal: number;
  insurerApproved: number;
  insurerSettled: number;
  depositsHeld: number;
  patientPayable: number;
  aboveApproved: number;
}

export interface InsuranceDischargeReadiness {
  ready: boolean;
  blockers: string[];
}

export interface AdmissionInsurance {
  admissionId: string;
  admissionNumber: string;
  policy: AdmissionPolicy | null;
  documents: AdmissionInsuranceDocument[];
  preAuthorizations: CoveragePosition;
  claims: CoveragePosition;
  liability: LiabilitySplit;
  dischargeReadiness: InsuranceDischargeReadiness;
}

export interface RaisePreAuthPayload {
  procedure: string;
  estimatedAmount: number;
  diagnosis?: string;
  hbpPackageId?: string;
}

export const ipdInsuranceService = {
  getPosition: (admissionId: string) =>
    clientApi<AdmissionInsurance>(`/ipd/admissions/${admissionId}/insurance`, {
      cache: "no-store",
    }),

  /** Pass no link id to take the stay off its policy. */
  setPolicy: (admissionId: string, patientInsuranceLinkId?: string) =>
    clientApi<AdmissionInsurance>(
      `/ipd/admissions/${admissionId}/insurance/policy`,
      {
        method: "PUT",
        body: JSON.stringify(
          patientInsuranceLinkId ? { patientInsuranceLinkId } : {},
        ),
      },
    ),

  raisePreAuthorization: (admissionId: string, payload: RaisePreAuthPayload) =>
    clientApi<AdmissionInsurance>(
      `/ipd/admissions/${admissionId}/insurance/pre-authorization`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
};
