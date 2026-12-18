"use client";

import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type { PaginatedData } from "@/types/api";
import type {
  ApiOperationData,
  ApiOperationPaginated,
  ApiOperationRequest,
} from "@/types/openapi.helpers";
import {
  buildMedicalMasterListQuery,
  type MedicalMasterStatusFilter,
} from "@/components/tenant/features/medical-masters/medical-masters.helpers";

export type ClaimTypeItem = ApiOperationData<"ClaimTypeController_getById">;
type ClaimTypeListResponse = ApiOperationPaginated<"ClaimTypeController_list">;
export type ClaimTypePayload =
  ApiOperationRequest<"ClaimTypeController_create">;

// Hand-written until openapi.generated.ts is regenerated with the HBP package endpoints.
export type HbpPackageItem = {
  id: string;
  branchId: string;
  branchName?: string | null;
  packageCode: string;
  packageName: string;
  specialty?: string | null;
  procedureCategory?: string | null;
  rate: number;
  requiresPreAuth: boolean;
  expectedStayDays?: number | null;
  description?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};
export type HbpPackagePayload = {
  branchId: string;
  packageCode: string;
  packageName: string;
  specialty?: string;
  procedureCategory?: string;
  rate: number;
  requiresPreAuth?: boolean;
  expectedStayDays?: number;
  description?: string;
  isActive?: boolean;
};
type HbpPackageListResponse = PaginatedData<HbpPackageItem>;

export type InsuranceProviderTypeItem =
  ApiOperationData<"InsuranceProviderTypeController_getById">;
type InsuranceProviderTypeListResponse =
  ApiOperationPaginated<"InsuranceProviderTypeController_list">;
export type InsuranceProviderTypePayload =
  ApiOperationRequest<"InsuranceProviderTypeController_create">;

export type InsuranceProviderItem =
  ApiOperationData<"InsuranceProviderController_getById">;
type InsuranceProviderListResponse =
  ApiOperationPaginated<"InsuranceProviderController_list">;
export type InsuranceProviderPayload =
  ApiOperationRequest<"InsuranceProviderController_create">;

export type TpaItem = ApiOperationData<"TpaController_getById">;
type TpaListResponse = ApiOperationPaginated<"TpaController_list">;
export type TpaPayload = ApiOperationRequest<"TpaController_create">;

export type InsuranceTpaMappingItem =
  ApiOperationData<"InsuranceTpaMappingController_getById">;
type InsuranceTpaMappingListResponse =
  ApiOperationPaginated<"InsuranceTpaMappingController_list">;
export type InsuranceTpaMappingPayload =
  ApiOperationRequest<"InsuranceTpaMappingController_create">;

export type HospitalInsuranceMappingItem =
  ApiOperationData<"HospitalInsuranceMappingController_getById">;
type HospitalInsuranceMappingListResponse =
  ApiOperationPaginated<"HospitalInsuranceMappingController_list">;
export type HospitalInsuranceMappingPayload =
  ApiOperationRequest<"HospitalInsuranceMappingController_create">;

export type PolicyItem = ApiOperationData<"PolicyController_getById">;
type PolicyListResponse = ApiOperationPaginated<"PolicyController_list">;
export type PolicyPayload = ApiOperationRequest<"PolicyController_create">;

export type PolicyCoverageItem =
  ApiOperationData<"PolicyCoverageController_getById">;
type PolicyCoverageListResponse =
  ApiOperationPaginated<"PolicyCoverageController_list">;
export type PolicyCoveragePayload =
  ApiOperationRequest<"PolicyCoverageController_create">;

export type PolicyExclusionItem =
  ApiOperationData<"PolicyExclusionController_getById">;
type PolicyExclusionListResponse =
  ApiOperationPaginated<"PolicyExclusionController_list">;
export type PolicyExclusionPayload =
  ApiOperationRequest<"PolicyExclusionController_create">;

export type PatientInsuranceLinkItem =
  ApiOperationData<"PatientInsuranceLinkController_getById">;
type PatientInsuranceLinkListResponse =
  ApiOperationPaginated<"PatientInsuranceLinkController_list">;
export type PatientInsuranceLinkPayload =
  ApiOperationRequest<"PatientInsuranceLinkController_create">;

export type PmjayBisSearchType = "FAMILY_ID" | "AADHAAR" | "PMJAY_ID";

export type PmjayBisSearchPayload = {
  searchType: PmjayBisSearchType;
  searchValue: string;
  state?: string;
  branchId?: string;
};

export type PmjayBisBeneficiary = {
  pmjayId: string;
  familyId: string;
  beneficiaryName: string;
  gender: string;
  age: number;
  cardStatus: "ISSUED" | "PENDING_EKYC";
  schemeName: string;
  state: string;
  district: string;
  category: "RURAL" | "URBAN";
  validTill: string;
};

export type PmjayBeneficiarySnapshot = Omit<
  PmjayBisBeneficiary,
  "gender" | "schemeName"
> & {
  gender: "M" | "F" | "O";
};

export type PmjayConsentMode = "WRITTEN" | "VERBAL" | "OTP";
export type PmjayKycStatus = "NOT_STARTED" | "OTP_SENT" | "VERIFIED" | "FAILED";

export type PmjayPatientMatch = {
  status: "MATCHED" | "MISMATCH";
  nameScore: number;
  genderMatches: boolean;
  ageMatches: boolean;
  reasons: string[];
  patientName: string;
};

export type PmjayEkycOtpResult = {
  kycStatus: PmjayKycStatus;
  expiresAt: string | null;
  message: string;
  simulatedOtp: string | null;
};

/** Fields added to the patient-link response for PM-JAY links. */
export type PmjayLinkExtras = {
  pmjayFamilyId?: string | null;
  pmjayBeneficiaryName?: string | null;
  pmjayGender?: string | null;
  pmjayAge?: number | null;
  pmjayState?: string | null;
  pmjayDistrict?: string | null;
  pmjayCategory?: string | null;
  pmjayCardStatus?: string | null;
  pmjayValidTill?: string | null;
  patientMatchStatus?: string | null;
  patientMatchRemarks?: string | null;
  kycStatus?: string | null;
  kycVerifiedAt?: string | null;
  consentGiven?: boolean | null;
  consentMode?: string | null;
  consentCapturedAt?: string | null;
};

export type PmjayLinkPayloadExtras = {
  pmjayBeneficiary?: PmjayBeneficiarySnapshot;
  matchOverrideReason?: string;
};

export type PmjayBisSearchResponse = {
  found: boolean;
  beneficiaries: PmjayBisBeneficiary[];
  remarks: string;
  checkedAt: string;
  mode: "SIMULATION" | "LIVE";
};

export type PmjayIntegrationMode = "SIMULATION" | "LIVE";

export type PmjayIntegrationSetting = {
  id: string | null;
  branchId: string;
  branchName: string | null;
  mode: PmjayIntegrationMode;
  hospitalEmpanelmentId: string | null;
  bisBaseUrl: string | null;
  tokenUrl: string | null;
  clientId: string | null;
  hasClientSecret: boolean;
  lastTestedAt: string | null;
  lastTestStatus: "SUCCESS" | "FAILED" | null;
  lastTestMessage: string | null;
  isActive: boolean;
  updatedAt: string | null;
};

export type PmjayIntegrationSettingPayload = {
  branchId: string;
  mode: PmjayIntegrationMode;
  hospitalEmpanelmentId?: string;
  bisBaseUrl?: string;
  tokenUrl?: string;
  clientId?: string;
  /** Write-only; omit or leave empty to keep the stored secret. */
  clientSecret?: string;
  isActive?: boolean;
};

export type VingsIntegrationMode = "SIMULATION" | "LIVE";

export type VingsIntegrationSetting = {
  id: string | null;
  tenantId?: string;
  branchId: string;
  branchName: string | null;
  mode: VingsIntegrationMode;
  hospitalRohiniCode: string | null;
  vidalProviderId: string | null;
  vingsBaseUrl: string | null;
  apiKey: string | null;
  hasApiSecret: boolean;
  lastTestedAt: string | null;
  lastTestStatus: "SUCCESS" | "FAILED" | null;
  lastTestMessage: string | null;
  isActive: boolean;
  updatedAt: string | null;
};

export type VingsIntegrationSettingPayload = {
  branchId: string;
  mode: VingsIntegrationMode;
  hospitalRohiniCode?: string;
  vidalProviderId?: string;
  vingsBaseUrl?: string;
  apiKey?: string;
  /** Write-only; omit or leave empty to keep the stored secret. */
  apiSecret?: string;
  isActive?: boolean;
};

export function pmjaySearchPlaceholder(type: PmjayBisSearchType): string {
  switch (type) {
    case "AADHAAR":
      return "e.g. 1234 5678 9012";
    case "PMJAY_ID":
      return "e.g. KA-09-482109";
    case "FAMILY_ID":
    default:
      return "e.g. 4821-0935-67";
  }
}

export type CashlessClaimHistoryEntry = {
  id: string;
  action: string;
  actorName: string;
  actorEmail: string | null;
  oldData: Record<string, unknown> | null;
  newData: Record<string, unknown> | null;
  createdAt: string;
};

export type CashlessClaimItem =
  ApiOperationData<"CashlessClaimController_getById"> & {
    hbpPackageId?: string | null;
  };
type CashlessClaimListResponse =
  ApiOperationPaginated<"CashlessClaimController_list">;
export type CashlessClaimPayload =
  ApiOperationRequest<"CashlessClaimController_create"> & {
    hbpPackageId?: string;
  };
export type DecideCashlessClaimPayload =
  ApiOperationRequest<"CashlessClaimController_decide">;
export type SettleCashlessClaimPayload =
  ApiOperationRequest<"CashlessClaimController_settle">;

export type PreAuthorizationHistoryEntry = {
  id: string;
  action: string;
  actorName: string;
  actorEmail: string | null;
  oldData: Record<string, unknown> | null;
  newData: Record<string, unknown> | null;
  createdAt: string;
};

export type ReimbursementClaimHistoryEntry = {
  id: string;
  action: string;
  actorName: string;
  actorEmail: string | null;
  oldData: Record<string, unknown> | null;
  newData: Record<string, unknown> | null;
  createdAt: string;
};

export type PreAuthorizationItem =
  ApiOperationData<"PreAuthorizationController_getById">;
type PreAuthorizationListResponse =
  ApiOperationPaginated<"PreAuthorizationController_list">;
export type PreAuthorizationPayload =
  ApiOperationRequest<"PreAuthorizationController_create"> & {
    hbpPackageId?: string;
  };
export type DecidePreAuthorizationPayload =
  ApiOperationRequest<"PreAuthorizationController_decide">;
export type RespondPreAuthorizationQueryPayload =
  ApiOperationRequest<"PreAuthorizationController_respondToQuery">;
export type EnhancePreAuthorizationPayload = {
  additionalAmount: number;
  reason: string;
  clinicalNotes?: string;
};

export type InsuranceDocumentItem =
  ApiOperationData<"InsuranceDocumentController_getById"> & {
    vingsDocumentId?: string | null;
    vingsSyncStatus?: string | null;
    vingsSyncedAt?: string | null;
  };
type InsuranceDocumentListResponse =
  ApiOperationPaginated<"InsuranceDocumentController_list">;
export type VerifyInsuranceDocumentPayload =
  ApiOperationRequest<"InsuranceDocumentController_verify">;

export type InsuranceSlaRuleItem =
  ApiOperationData<"InsuranceSlaRuleController_getById">;
type InsuranceSlaRuleListResponse =
  ApiOperationPaginated<"InsuranceSlaRuleController_list">;
export type InsuranceSlaRulePayload =
  ApiOperationRequest<"InsuranceSlaRuleController_create">;

export type PaymentReconciliationItem =
  ApiOperationData<"PaymentReconciliationController_getById">;
type PaymentReconciliationListResponse =
  ApiOperationPaginated<"PaymentReconciliationController_list">;
export type PaymentReconciliationPayload =
  ApiOperationRequest<"PaymentReconciliationController_create">;
export type ReconcilePaymentPayload =
  ApiOperationRequest<"PaymentReconciliationController_reconcile">;
export type DisputePaymentReconciliationPayload =
  ApiOperationRequest<"PaymentReconciliationController_dispute">;

export type ClaimSettlementItem =
  ApiOperationData<"ClaimSettlementController_getById">;
type ClaimSettlementListResponse =
  ApiOperationPaginated<"ClaimSettlementController_list">;
export type ClaimSettlementPayload =
  ApiOperationRequest<"ClaimSettlementController_create">;
export type ProcessClaimSettlementPayload =
  ApiOperationRequest<"ClaimSettlementController_process">;
export type SettleClaimSettlementPayload =
  ApiOperationRequest<"ClaimSettlementController_settle">;
export type DisputeClaimSettlementPayload =
  ApiOperationRequest<"ClaimSettlementController_dispute">;

export type DischargeAuthorizationHistoryEntry = {
  id: string;
  action: string;
  actorName: string;
  actorEmail: string | null;
  oldData: Record<string, unknown> | null;
  newData: Record<string, unknown> | null;
  createdAt: string;
};

export type DischargeAuthorizationItem =
  ApiOperationData<"DischargeAuthorizationController_getById">;
type DischargeAuthorizationListResponse =
  ApiOperationPaginated<"DischargeAuthorizationController_list">;
export type DischargeAuthorizationPayload =
  ApiOperationRequest<"DischargeAuthorizationController_create">;
export type DecideDischargeAuthorizationPayload =
  ApiOperationRequest<"DischargeAuthorizationController_decide">;
export type RespondDischargeAuthorizationQueryPayload =
  ApiOperationRequest<"DischargeAuthorizationController_respondToQuery">;

export type InsuranceQueryItem =
  ApiOperationData<"InsuranceQueryController_getById"> & {
    vingsQueryId?: string | null;
    source?: string | null;
  };
type InsuranceQueryListResponse =
  ApiOperationPaginated<"InsuranceQueryController_list">;
export type InsuranceQueryPayload =
  ApiOperationRequest<"InsuranceQueryController_create">;
export type AssignInsuranceQueryPayload =
  ApiOperationRequest<"InsuranceQueryController_assign">;
export type RespondInsuranceQueryPayload =
  ApiOperationRequest<"InsuranceQueryController_respond">;
export type ResolveInsuranceQueryPayload =
  ApiOperationRequest<"InsuranceQueryController_resolve">;
export type SyncVingsQueriesPayload = {
  branchId?: string;
  entityType?: "PRE_AUTHORIZATION" | "CASHLESS_CLAIM";
  entityId?: string;
};
export type SyncVingsQueriesResponse = {
  mode: "SIMULATION" | "LIVE";
  fetchedCount: number;
  importedCount: number;
  skippedCount: number;
  remarks: string;
  queries: InsuranceQueryItem[];
};

export type ReimbursementClaimItem =
  ApiOperationData<"ReimbursementClaimController_getById">;
type ReimbursementClaimListResponse =
  ApiOperationPaginated<"ReimbursementClaimController_list">;
export type ReimbursementClaimPayload =
  ApiOperationRequest<"ReimbursementClaimController_create">;
export type DecideReimbursementClaimPayload =
  ApiOperationRequest<"ReimbursementClaimController_decide">;
export type SettleReimbursementClaimPayload =
  ApiOperationRequest<"ReimbursementClaimController_settle">;

export type InsuranceMasterListInput = {
  search?: string;
  status?: MedicalMasterStatusFilter;
  page?: number;
  pageSize?: number;
};

function buildListQuery(input: InsuranceMasterListInput) {
  return buildMedicalMasterListQuery(input);
}

/** Appends `filter.<column>=$eq:<value>` query params for simple EQ filters not covered by InsuranceMasterListInput. */
function appendEqFilters(query: string, filters: Record<string, string | undefined>) {
  let result = query;
  for (const [column, value] of Object.entries(filters)) {
    if (!value) continue;
    const separator = result.includes("?") ? "&" : "?";
    result += `${separator}filter.${column}=$eq:${encodeURIComponent(value)}`;
  }
  return result;
}

export type CashlessClaimStatusFilter =
  | "all"
  | "DRAFT"
  | "SUBMITTED"
  | "APPROVED"
  | "PARTIALLY_APPROVED"
  | "REJECTED"
  | "SETTLED"
  | "CANCELLED";

export type CashlessClaimListInput = {
  search?: string;
  status?: CashlessClaimStatusFilter;
  page?: number;
  pageSize?: number;
};

function buildCashlessClaimListQuery(input: CashlessClaimListInput) {
  const query = new URLSearchParams();
  if (input.search?.trim()) {
    query.set("search", input.search.trim());
  }
  if (input.status && input.status !== "all") {
    query.set("filter.status", `$eq:${input.status}`);
  }
  query.set("page", String(input.page ?? 1));
  query.set("limit", String(input.pageSize ?? 10));
  return `?${query.toString()}`;
}

export type PreAuthorizationStatusFilter =
  | "all"
  | "DRAFT"
  | "SUBMITTED"
  | "UNDER_REVIEW"
  | "QUERY"
  | "APPROVED"
  | "PARTIALLY_APPROVED"
  | "REJECTED"
  | "CANCELLED"
  | "EXPIRED";

export type PreAuthorizationListInput = {
  search?: string;
  status?: PreAuthorizationStatusFilter;
  page?: number;
  pageSize?: number;
};

function buildPreAuthorizationListQuery(input: PreAuthorizationListInput) {
  const query = new URLSearchParams();
  if (input.search?.trim()) {
    query.set("search", input.search.trim());
  }
  if (input.status && input.status !== "all") {
    query.set("filter.status", `$eq:${input.status}`);
  }
  query.set("page", String(input.page ?? 1));
  query.set("limit", String(input.pageSize ?? 10));
  return `?${query.toString()}`;
}

export type ReimbursementClaimStatusFilter =
  | "all"
  | "DRAFT"
  | "SUBMITTED"
  | "APPROVED"
  | "PARTIALLY_APPROVED"
  | "REJECTED"
  | "SETTLED"
  | "CANCELLED";

export type ReimbursementClaimListInput = {
  search?: string;
  status?: ReimbursementClaimStatusFilter;
  page?: number;
  pageSize?: number;
};

function buildReimbursementClaimListQuery(input: ReimbursementClaimListInput) {
  const query = new URLSearchParams();
  if (input.search?.trim()) {
    query.set("search", input.search.trim());
  }
  if (input.status && input.status !== "all") {
    query.set("filter.status", `$eq:${input.status}`);
  }
  query.set("page", String(input.page ?? 1));
  query.set("limit", String(input.pageSize ?? 10));
  return `?${query.toString()}`;
}

export type PaymentReconciliationStatusFilter =
  | "all"
  | "PENDING"
  | "RECONCILED"
  | "SHORT_SETTLEMENT"
  | "EXCESS_SETTLEMENT"
  | "DISPUTED";

export type PaymentReconciliationListInput = {
  search?: string;
  status?: PaymentReconciliationStatusFilter;
  page?: number;
  pageSize?: number;
};

function buildPaymentReconciliationListQuery(input: PaymentReconciliationListInput) {
  const query = new URLSearchParams();
  if (input.search?.trim()) {
    query.set("search", input.search.trim());
  }
  if (input.status && input.status !== "all") {
    query.set("filter.status", `$eq:${input.status}`);
  }
  query.set("page", String(input.page ?? 1));
  query.set("limit", String(input.pageSize ?? 10));
  return `?${query.toString()}`;
}

export type ClaimSettlementStatusFilter =
  | "all"
  | "PENDING"
  | "PROCESSING"
  | "SETTLED"
  | "FAILED"
  | "DISPUTED"
  | "CANCELLED";

export type ClaimSettlementListInput = {
  search?: string;
  status?: ClaimSettlementStatusFilter;
  page?: number;
  pageSize?: number;
};

function buildClaimSettlementListQuery(input: ClaimSettlementListInput) {
  const query = new URLSearchParams();
  if (input.search?.trim()) {
    query.set("search", input.search.trim());
  }
  if (input.status && input.status !== "all") {
    query.set("filter.status", `$eq:${input.status}`);
  }
  query.set("page", String(input.page ?? 1));
  query.set("limit", String(input.pageSize ?? 10));
  return `?${query.toString()}`;
}

export type DischargeAuthorizationStatusFilter =
  | "all"
  | "DRAFT"
  | "SUBMITTED"
  | "UNDER_REVIEW"
  | "QUERY"
  | "APPROVED"
  | "PARTIALLY_APPROVED"
  | "REJECTED"
  | "CANCELLED"
  | "EXPIRED";

export type DischargeAuthorizationListInput = {
  search?: string;
  status?: DischargeAuthorizationStatusFilter;
  page?: number;
  pageSize?: number;
};

function buildDischargeAuthorizationListQuery(input: DischargeAuthorizationListInput) {
  const query = new URLSearchParams();
  if (input.search?.trim()) {
    query.set("search", input.search.trim());
  }
  if (input.status && input.status !== "all") {
    query.set("filter.status", `$eq:${input.status}`);
  }
  query.set("page", String(input.page ?? 1));
  query.set("limit", String(input.pageSize ?? 10));
  return `?${query.toString()}`;
}

export type InsuranceDocumentListInput = {
  search?: string;
  entityType?: string;
  documentType?: string;
  verificationStatus?: string;
  page?: number;
  pageSize?: number;
};

function buildInsuranceDocumentListQuery(input: InsuranceDocumentListInput) {
  const query = new URLSearchParams();
  if (input.search?.trim()) {
    query.set("search", input.search.trim());
  }
  if (input.entityType) {
    query.set("filter.entityType", `$eq:${input.entityType}`);
  }
  if (input.documentType) {
    query.set("filter.documentType", `$eq:${input.documentType}`);
  }
  if (input.verificationStatus) {
    query.set("filter.verificationStatus", `$eq:${input.verificationStatus}`);
  }
  query.set("page", String(input.page ?? 1));
  query.set("limit", String(input.pageSize ?? 10));
  return `?${query.toString()}`;
}

export type InsuranceQueryStatusFilter =
  | "all"
  | "OPEN"
  | "ASSIGNED"
  | "IN_PROGRESS"
  | "RESPONDED"
  | "UNDER_REVIEW"
  | "RESOLVED"
  | "CLOSED";

export type InsuranceQueryListInput = {
  search?: string;
  status?: InsuranceQueryStatusFilter;
  page?: number;
  pageSize?: number;
};

function buildInsuranceQueryListQuery(input: InsuranceQueryListInput) {
  const query = new URLSearchParams();
  if (input.search?.trim()) {
    query.set("search", input.search.trim());
  }
  if (input.status && input.status !== "all") {
    query.set("filter.status", `$eq:${input.status}`);
  }
  query.set("page", String(input.page ?? 1));
  query.set("limit", String(input.pageSize ?? 10));
  return `?${query.toString()}`;
}

export const insuranceMastersService = {
  listClaimTypes: async (input: InsuranceMasterListInput) =>
    clientPaginatedApi<ClaimTypeItem>(
      `/insurance/claim-types${buildListQuery(input)}`,
      { cache: "no-store" },
    ) as Promise<ClaimTypeListResponse>,

  createClaimType: async (payload: ClaimTypePayload) =>
    clientApi<ClaimTypeItem>("/insurance/claim-types", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateClaimType: async (id: string, payload: ClaimTypePayload) =>
    clientApi<ClaimTypeItem>(`/insurance/claim-types/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteClaimType: async (id: string) =>
    clientApi<ClaimTypeItem>(`/insurance/claim-types/${id}`, {
      method: "DELETE",
    }),

  listHbpPackages: async (
    input: InsuranceMasterListInput,
    options: { branchId?: string; specialty?: string } = {},
  ) => {
    let query = appendEqFilters(buildListQuery(input), {
      specialty: options.specialty,
    });
    if (options.branchId) {
      query += `${query.includes("?") ? "&" : "?"}branchId=${encodeURIComponent(options.branchId)}`;
    }
    return clientPaginatedApi<HbpPackageItem>(`/insurance/hbp-packages${query}`, {
      cache: "no-store",
    }) as Promise<HbpPackageListResponse>;
  },

  createHbpPackage: async (payload: HbpPackagePayload) =>
    clientApi<HbpPackageItem>("/insurance/hbp-packages", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateHbpPackage: async (id: string, payload: HbpPackagePayload) =>
    clientApi<HbpPackageItem>(`/insurance/hbp-packages/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteHbpPackage: async (id: string) =>
    clientApi<HbpPackageItem>(`/insurance/hbp-packages/${id}`, {
      method: "DELETE",
    }),

  listInsuranceProviderTypes: async (input: InsuranceMasterListInput) =>
    clientPaginatedApi<InsuranceProviderTypeItem>(
      `/insurance/provider-types${buildListQuery(input)}`,
      { cache: "no-store" },
    ) as Promise<InsuranceProviderTypeListResponse>,

  createInsuranceProviderType: async (payload: InsuranceProviderTypePayload) =>
    clientApi<InsuranceProviderTypeItem>("/insurance/provider-types", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateInsuranceProviderType: async (
    id: string,
    payload: InsuranceProviderTypePayload,
  ) =>
    clientApi<InsuranceProviderTypeItem>(`/insurance/provider-types/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteInsuranceProviderType: async (id: string) =>
    clientApi<InsuranceProviderTypeItem>(`/insurance/provider-types/${id}`, {
      method: "DELETE",
    }),

  listInsuranceProviders: async (
    input: InsuranceMasterListInput & { providerTypeId?: string },
  ) => {
    const query = appendEqFilters(buildListQuery(input), {
      providerTypeId: input.providerTypeId,
    });
    return clientPaginatedApi<InsuranceProviderItem>(
      `/insurance/providers${query}`,
      { cache: "no-store" },
    ) as Promise<InsuranceProviderListResponse>;
  },

  createInsuranceProvider: async (payload: InsuranceProviderPayload) =>
    clientApi<InsuranceProviderItem>("/insurance/providers", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateInsuranceProvider: async (
    id: string,
    payload: InsuranceProviderPayload,
  ) =>
    clientApi<InsuranceProviderItem>(`/insurance/providers/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteInsuranceProvider: async (id: string) =>
    clientApi<InsuranceProviderItem>(`/insurance/providers/${id}`, {
      method: "DELETE",
    }),

  listTpas: async (input: InsuranceMasterListInput) =>
    clientPaginatedApi<TpaItem>(`/insurance/tpas${buildListQuery(input)}`, {
      cache: "no-store",
    }) as Promise<TpaListResponse>,

  createTpa: async (payload: TpaPayload) =>
    clientApi<TpaItem>("/insurance/tpas", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateTpa: async (id: string, payload: TpaPayload) =>
    clientApi<TpaItem>(`/insurance/tpas/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteTpa: async (id: string) =>
    clientApi<TpaItem>(`/insurance/tpas/${id}`, {
      method: "DELETE",
    }),

  listInsuranceTpaMappings: async (
    input: InsuranceMasterListInput & { insurerId?: string; tpaId?: string },
  ) => {
    const query = appendEqFilters(buildListQuery(input), {
      insurerId: input.insurerId,
      tpaId: input.tpaId,
    });
    return clientPaginatedApi<InsuranceTpaMappingItem>(
      `/insurance/tpa-mappings${query}`,
      { cache: "no-store" },
    ) as Promise<InsuranceTpaMappingListResponse>;
  },

  createInsuranceTpaMapping: async (payload: InsuranceTpaMappingPayload) =>
    clientApi<InsuranceTpaMappingItem>("/insurance/tpa-mappings", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateInsuranceTpaMapping: async (
    id: string,
    payload: InsuranceTpaMappingPayload,
  ) =>
    clientApi<InsuranceTpaMappingItem>(`/insurance/tpa-mappings/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteInsuranceTpaMapping: async (id: string) =>
    clientApi<InsuranceTpaMappingItem>(`/insurance/tpa-mappings/${id}`, {
      method: "DELETE",
    }),

  listHospitalInsuranceMappings: async (
    input: InsuranceMasterListInput & { insurerId?: string },
  ) => {
    const query = appendEqFilters(buildListQuery(input), {
      insurerId: input.insurerId,
    });
    return clientPaginatedApi<HospitalInsuranceMappingItem>(
      `/insurance/hospital-mappings${query}`,
      { cache: "no-store" },
    ) as Promise<HospitalInsuranceMappingListResponse>;
  },

  createHospitalInsuranceMapping: async (
    payload: HospitalInsuranceMappingPayload,
  ) =>
    clientApi<HospitalInsuranceMappingItem>("/insurance/hospital-mappings", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateHospitalInsuranceMapping: async (
    id: string,
    payload: HospitalInsuranceMappingPayload,
  ) =>
    clientApi<HospitalInsuranceMappingItem>(
      `/insurance/hospital-mappings/${id}`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    ),

  deleteHospitalInsuranceMapping: async (id: string) =>
    clientApi<HospitalInsuranceMappingItem>(
      `/insurance/hospital-mappings/${id}`,
      {
        method: "DELETE",
      },
    ),

  listPolicies: async (
    input: InsuranceMasterListInput & { insurerId?: string },
  ) => {
    const query = appendEqFilters(buildListQuery(input), {
      insurerId: input.insurerId,
    });
    return clientPaginatedApi<PolicyItem>(
      `/insurance/policies${query}`,
      { cache: "no-store" },
    ) as Promise<PolicyListResponse>;
  },

  createPolicy: async (payload: PolicyPayload) =>
    clientApi<PolicyItem>("/insurance/policies", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updatePolicy: async (id: string, payload: PolicyPayload) =>
    clientApi<PolicyItem>(`/insurance/policies/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deletePolicy: async (id: string) =>
    clientApi<PolicyItem>(`/insurance/policies/${id}`, {
      method: "DELETE",
    }),

  listPolicyCoverages: async (
    input: InsuranceMasterListInput & { policyId?: string },
  ) => {
    const query = appendEqFilters(buildListQuery(input), {
      policyId: input.policyId,
    });
    return clientPaginatedApi<PolicyCoverageItem>(
      `/insurance/policy-coverages${query}`,
      { cache: "no-store" },
    ) as Promise<PolicyCoverageListResponse>;
  },

  createPolicyCoverage: async (payload: PolicyCoveragePayload) =>
    clientApi<PolicyCoverageItem>("/insurance/policy-coverages", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updatePolicyCoverage: async (id: string, payload: PolicyCoveragePayload) =>
    clientApi<PolicyCoverageItem>(`/insurance/policy-coverages/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deletePolicyCoverage: async (id: string) =>
    clientApi<PolicyCoverageItem>(`/insurance/policy-coverages/${id}`, {
      method: "DELETE",
    }),

  listPolicyExclusions: async (
    input: InsuranceMasterListInput & { policyId?: string },
  ) => {
    const query = appendEqFilters(buildListQuery(input), {
      policyId: input.policyId,
    });
    return clientPaginatedApi<PolicyExclusionItem>(
      `/insurance/policy-exclusions${query}`,
      { cache: "no-store" },
    ) as Promise<PolicyExclusionListResponse>;
  },

  createPolicyExclusion: async (payload: PolicyExclusionPayload) =>
    clientApi<PolicyExclusionItem>("/insurance/policy-exclusions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updatePolicyExclusion: async (id: string, payload: PolicyExclusionPayload) =>
    clientApi<PolicyExclusionItem>(`/insurance/policy-exclusions/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deletePolicyExclusion: async (id: string) =>
    clientApi<PolicyExclusionItem>(`/insurance/policy-exclusions/${id}`, {
      method: "DELETE",
    }),

  /** `patientId` narrows the list to one patient, for the ward screens. */
  listPatientInsuranceLinks: async (
    input: InsuranceMasterListInput,
    options: { patientId?: string } = {},
  ) =>
    clientPaginatedApi<PatientInsuranceLinkItem>(
      `/insurance/patient-links${appendEqFilters(buildListQuery(input), {
        patientId: options.patientId,
      })}`,
      { cache: "no-store" },
    ) as Promise<PatientInsuranceLinkListResponse>,

  createPatientInsuranceLink: async (
    payload: PatientInsuranceLinkPayload & PmjayLinkPayloadExtras,
  ) =>
    clientApi<PatientInsuranceLinkItem>("/insurance/patient-links", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updatePatientInsuranceLink: async (
    id: string,
    payload: PatientInsuranceLinkPayload & PmjayLinkPayloadExtras,
  ) =>
    clientApi<PatientInsuranceLinkItem>(`/insurance/patient-links/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deletePatientInsuranceLink: async (id: string) =>
    clientApi<PatientInsuranceLinkItem>(`/insurance/patient-links/${id}`, {
      method: "DELETE",
    }),

  verifyPatientInsuranceLinkEligibility: async (id: string) =>
    clientApi<PatientInsuranceLinkItem>(
      `/insurance/patient-links/${id}/verify-eligibility`,
      { method: "POST" },
    ),

  autoVerifyPatientInsuranceLinkEligibility: async (id: string) =>
    clientApi<PatientInsuranceLinkItem>(
      `/insurance/patient-links/${id}/auto-verify-eligibility`,
      { method: "POST" },
    ),

  getPmjayIntegrationSetting: async (branchId: string) =>
    clientApi<PmjayIntegrationSetting>(
      `/insurance/pmjay-settings/${branchId}`,
    ),

  savePmjayIntegrationSetting: async (payload: PmjayIntegrationSettingPayload) =>
    clientApi<PmjayIntegrationSetting>("/insurance/pmjay-settings", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  testPmjayConnection: async (branchId: string) =>
    clientApi<PmjayIntegrationSetting>(
      `/insurance/pmjay-settings/${branchId}/test-connection`,
      { method: "POST" },
    ),

  getVingsIntegrationSetting: async (branchId: string) =>
    clientApi<VingsIntegrationSetting>(
      `/insurance/vings-settings/${branchId}`,
    ),

  saveVingsIntegrationSetting: async (payload: VingsIntegrationSettingPayload) =>
    clientApi<VingsIntegrationSetting>("/insurance/vings-settings", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  testVingsConnection: async (branchId: string) =>
    clientApi<{ success: boolean; status: string; message: string; mode: string }>(
      "/insurance/vings-settings/test-connection",
      { method: "POST", body: JSON.stringify({ branchId }) },
    ),

  searchPmjayBeneficiary: async (payload: PmjayBisSearchPayload) =>
    clientApi<PmjayBisSearchResponse>(
      "/insurance/patient-links/pmjay/search-beneficiary",
      { method: "POST", body: JSON.stringify(payload) },
    ),

  matchPmjayPatient: async (payload: {
    patientId: string;
    beneficiary: PmjayBeneficiarySnapshot;
  }) =>
    clientApi<PmjayPatientMatch>("/insurance/patient-links/pmjay/match-patient", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  capturePmjayConsent: async (
    id: string,
    payload: { mode: PmjayConsentMode; accepted: true },
  ) =>
    clientApi<PatientInsuranceLinkItem & PmjayLinkExtras>(
      `/insurance/patient-links/${id}/pmjay/consent`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  sendPmjayEkycOtp: async (id: string) =>
    clientApi<PmjayEkycOtpResult>(
      `/insurance/patient-links/${id}/pmjay/ekyc/send-otp`,
      { method: "POST" },
    ),

  verifyPmjayEkycOtp: async (id: string, payload: { otp: string }) =>
    clientApi<PatientInsuranceLinkItem & PmjayLinkExtras>(
      `/insurance/patient-links/${id}/pmjay/ekyc/verify-otp`,
      { method: "POST", body: JSON.stringify(payload) },
    ),

  listCashlessClaims: async (input: CashlessClaimListInput) =>
    clientPaginatedApi<CashlessClaimItem>(
      `/insurance/cashless-claims${buildCashlessClaimListQuery(input)}`,
      { cache: "no-store" },
    ) as Promise<CashlessClaimListResponse>,

  getCashlessClaim: async (id: string) =>
    clientApi<CashlessClaimItem>(`/insurance/cashless-claims/${id}`),

  createCashlessClaim: async (payload: CashlessClaimPayload) =>
    clientApi<CashlessClaimItem>("/insurance/cashless-claims", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateCashlessClaim: async (id: string, payload: CashlessClaimPayload) =>
    clientApi<CashlessClaimItem>(`/insurance/cashless-claims/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteCashlessClaim: async (id: string) =>
    clientApi<CashlessClaimItem>(`/insurance/cashless-claims/${id}`, {
      method: "DELETE",
    }),

  submitCashlessClaim: async (id: string) =>
    clientApi<CashlessClaimItem>(`/insurance/cashless-claims/${id}/submit`, {
      method: "POST",
    }),

  syncCashlessClaimStatus: async (id: string) =>
    clientApi<CashlessClaimItem>(`/insurance/cashless-claims/${id}/sync-status`, {
      method: "POST",
    }),

  decideCashlessClaim: async (id: string, payload: DecideCashlessClaimPayload) =>
    clientApi<CashlessClaimItem>(`/insurance/cashless-claims/${id}/decide`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  settleCashlessClaim: async (id: string, payload: SettleCashlessClaimPayload) =>
    clientApi<CashlessClaimItem>(`/insurance/cashless-claims/${id}/settle`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  cancelCashlessClaim: async (id: string) =>
    clientApi<CashlessClaimItem>(`/insurance/cashless-claims/${id}/cancel`, {
      method: "POST",
    }),

  getCashlessClaimHistory: async (id: string) =>
    clientApi<CashlessClaimHistoryEntry[]>(
      `/insurance/cashless-claims/${id}/history`,
    ),

  createCashlessClaimFromDischargeAuth: async (dischargeAuthId: string) =>
    clientApi<CashlessClaimItem>(
      `/insurance/cashless-claims/from-discharge-auth/${dischargeAuthId}`,
      {
        method: "POST",
      },
    ),

  listPreAuthorizations: async (input: PreAuthorizationListInput) =>
    clientPaginatedApi<PreAuthorizationItem>(
      `/insurance/pre-authorizations${buildPreAuthorizationListQuery(input)}`,
      { cache: "no-store" },
    ) as Promise<PreAuthorizationListResponse>,

  getPreAuthorization: async (id: string) =>
    clientApi<PreAuthorizationItem>(`/insurance/pre-authorizations/${id}`),

  createPreAuthorization: async (payload: PreAuthorizationPayload) =>
    clientApi<PreAuthorizationItem>("/insurance/pre-authorizations", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updatePreAuthorization: async (id: string, payload: PreAuthorizationPayload) =>
    clientApi<PreAuthorizationItem>(`/insurance/pre-authorizations/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deletePreAuthorization: async (id: string) =>
    clientApi<PreAuthorizationItem>(`/insurance/pre-authorizations/${id}`, {
      method: "DELETE",
    }),

  submitPreAuthorization: async (id: string) =>
    clientApi<PreAuthorizationItem>(`/insurance/pre-authorizations/${id}/submit`, {
      method: "POST",
    }),

  decidePreAuthorization: async (
    id: string,
    payload: DecidePreAuthorizationPayload,
  ) =>
    clientApi<PreAuthorizationItem>(`/insurance/pre-authorizations/${id}/decide`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  respondPreAuthorizationQuery: async (
    id: string,
    payload: RespondPreAuthorizationQueryPayload,
  ) =>
    clientApi<PreAuthorizationItem>(
      `/insurance/pre-authorizations/${id}/respond-query`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  enhancePreAuthorization: async (
    id: string,
    payload: EnhancePreAuthorizationPayload,
  ) =>
    clientApi<PreAuthorizationItem>(
      `/insurance/pre-authorizations/${id}/enhance`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  syncPreAuthorizationStatus: async (id: string) =>
    clientApi<PreAuthorizationItem>(
      `/insurance/pre-authorizations/${id}/sync-status`,
      {
        method: "POST",
      },
    ),

  cancelPreAuthorization: async (id: string, payload?: { reason?: string }) =>
    clientApi<PreAuthorizationItem>(`/insurance/pre-authorizations/${id}/cancel`, {
      method: "POST",
      body: payload ? JSON.stringify(payload) : undefined,
    }),

  getPreAuthorizationHistory: async (id: string) =>
    clientApi<PreAuthorizationHistoryEntry[]>(
      `/insurance/pre-authorizations/${id}/history`,
    ),

  listReimbursementClaims: async (input: ReimbursementClaimListInput) =>
    clientPaginatedApi<ReimbursementClaimItem>(
      `/insurance/reimbursement-claims${buildReimbursementClaimListQuery(input)}`,
      { cache: "no-store" },
    ) as Promise<ReimbursementClaimListResponse>,

  getReimbursementClaim: async (id: string) =>
    clientApi<ReimbursementClaimItem>(`/insurance/reimbursement-claims/${id}`),

  createReimbursementClaim: async (payload: ReimbursementClaimPayload) =>
    clientApi<ReimbursementClaimItem>("/insurance/reimbursement-claims", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateReimbursementClaim: async (id: string, payload: ReimbursementClaimPayload) =>
    clientApi<ReimbursementClaimItem>(`/insurance/reimbursement-claims/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteReimbursementClaim: async (id: string) =>
    clientApi<ReimbursementClaimItem>(`/insurance/reimbursement-claims/${id}`, {
      method: "DELETE",
    }),

  submitReimbursementClaim: async (id: string) =>
    clientApi<ReimbursementClaimItem>(
      `/insurance/reimbursement-claims/${id}/submit`,
      { method: "POST" },
    ),

  decideReimbursementClaim: async (
    id: string,
    payload: DecideReimbursementClaimPayload,
  ) =>
    clientApi<ReimbursementClaimItem>(
      `/insurance/reimbursement-claims/${id}/decide`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  settleReimbursementClaim: async (
    id: string,
    payload: SettleReimbursementClaimPayload,
  ) =>
    clientApi<ReimbursementClaimItem>(
      `/insurance/reimbursement-claims/${id}/settle`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  cancelReimbursementClaim: async (id: string) =>
    clientApi<ReimbursementClaimItem>(
      `/insurance/reimbursement-claims/${id}/cancel`,
      { method: "POST" },
    ),

  getReimbursementClaimHistory: async (id: string) =>
    clientApi<ReimbursementClaimHistoryEntry[]>(
      `/insurance/reimbursement-claims/${id}/history`,
    ),

  listInsuranceQueries: async (input: InsuranceQueryListInput) =>
    clientPaginatedApi<InsuranceQueryItem>(
      `/insurance/queries${buildInsuranceQueryListQuery(input)}`,
      { cache: "no-store" },
    ) as Promise<InsuranceQueryListResponse>,

  getInsuranceQuery: async (id: string) =>
    clientApi<InsuranceQueryItem>(`/insurance/queries/${id}`),

  createInsuranceQuery: async (payload: InsuranceQueryPayload) =>
    clientApi<InsuranceQueryItem>("/insurance/queries", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateInsuranceQuery: async (id: string, payload: InsuranceQueryPayload) =>
    clientApi<InsuranceQueryItem>(`/insurance/queries/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteInsuranceQuery: async (id: string) =>
    clientApi<InsuranceQueryItem>(`/insurance/queries/${id}`, {
      method: "DELETE",
    }),

  assignInsuranceQuery: async (id: string, payload: AssignInsuranceQueryPayload) =>
    clientApi<InsuranceQueryItem>(`/insurance/queries/${id}/assign`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  startInsuranceQueryProgress: async (id: string) =>
    clientApi<InsuranceQueryItem>(`/insurance/queries/${id}/start-progress`, {
      method: "POST",
    }),

  respondInsuranceQuery: async (id: string, payload: RespondInsuranceQueryPayload) =>
    clientApi<InsuranceQueryItem>(`/insurance/queries/${id}/respond`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  reviewInsuranceQuery: async (id: string) =>
    clientApi<InsuranceQueryItem>(`/insurance/queries/${id}/review`, {
      method: "POST",
    }),

  resolveInsuranceQuery: async (id: string, payload: ResolveInsuranceQueryPayload) =>
    clientApi<InsuranceQueryItem>(`/insurance/queries/${id}/resolve`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  closeInsuranceQuery: async (id: string) =>
    clientApi<InsuranceQueryItem>(`/insurance/queries/${id}/close`, {
      method: "POST",
    }),

  syncVingsQueries: async (payload: SyncVingsQueriesPayload = {}) =>
    clientApi<SyncVingsQueriesResponse>("/insurance/queries/sync-vings", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listDischargeAuthorizations: async (input: DischargeAuthorizationListInput) =>
    clientPaginatedApi<DischargeAuthorizationItem>(
      `/insurance/discharge-authorizations${buildDischargeAuthorizationListQuery(input)}`,
      { cache: "no-store" },
    ) as Promise<DischargeAuthorizationListResponse>,

  getDischargeAuthorization: async (id: string) =>
    clientApi<DischargeAuthorizationItem>(`/insurance/discharge-authorizations/${id}`),

  createDischargeAuthorization: async (payload: DischargeAuthorizationPayload) =>
    clientApi<DischargeAuthorizationItem>("/insurance/discharge-authorizations", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateDischargeAuthorization: async (
    id: string,
    payload: DischargeAuthorizationPayload,
  ) =>
    clientApi<DischargeAuthorizationItem>(`/insurance/discharge-authorizations/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteDischargeAuthorization: async (id: string) =>
    clientApi<DischargeAuthorizationItem>(`/insurance/discharge-authorizations/${id}`, {
      method: "DELETE",
    }),

  submitDischargeAuthorization: async (id: string) =>
    clientApi<DischargeAuthorizationItem>(
      `/insurance/discharge-authorizations/${id}/submit`,
      { method: "POST", body: JSON.stringify({}) },
    ),

  decideDischargeAuthorization: async (
    id: string,
    payload: DecideDischargeAuthorizationPayload,
  ) =>
    clientApi<DischargeAuthorizationItem>(
      `/insurance/discharge-authorizations/${id}/decide`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  respondDischargeAuthorizationQuery: async (
    id: string,
    payload: RespondDischargeAuthorizationQueryPayload,
  ) =>
    clientApi<DischargeAuthorizationItem>(
      `/insurance/discharge-authorizations/${id}/respond-query`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  cancelDischargeAuthorization: async (id: string) =>
    clientApi<DischargeAuthorizationItem>(
      `/insurance/discharge-authorizations/${id}/cancel`,
      { method: "POST" },
    ),

  getDischargeAuthorizationHistory: async (id: string) =>
    clientApi<DischargeAuthorizationHistoryEntry[]>(
      `/insurance/discharge-authorizations/${id}/history`,
    ),

  lookupDischargeAuthorizationInvoices: async (patientInsuranceLinkId: string) =>
    clientApi<
      { id: string; invoiceNumber: string; total: number; status: string }[]
    >(
      `/insurance/discharge-authorizations/invoices?patientInsuranceLinkId=${patientInsuranceLinkId}`,
    ),

  listClaimSettlements: async (input: ClaimSettlementListInput) =>
    clientPaginatedApi<ClaimSettlementItem>(
      `/insurance/settlements${buildClaimSettlementListQuery(input)}`,
      { cache: "no-store" },
    ) as Promise<ClaimSettlementListResponse>,

  getClaimSettlement: async (id: string) =>
    clientApi<ClaimSettlementItem>(`/insurance/settlements/${id}`),

  createClaimSettlement: async (payload: ClaimSettlementPayload) =>
    clientApi<ClaimSettlementItem>("/insurance/settlements", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateClaimSettlement: async (id: string, payload: ClaimSettlementPayload) =>
    clientApi<ClaimSettlementItem>(`/insurance/settlements/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteClaimSettlement: async (id: string) =>
    clientApi<ClaimSettlementItem>(`/insurance/settlements/${id}`, {
      method: "DELETE",
    }),

  processClaimSettlement: async (id: string, payload: ProcessClaimSettlementPayload) =>
    clientApi<ClaimSettlementItem>(`/insurance/settlements/${id}/process`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  settleClaimSettlement: async (id: string, payload: SettleClaimSettlementPayload) =>
    clientApi<ClaimSettlementItem>(`/insurance/settlements/${id}/settle`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  markClaimSettlementFailed: async (id: string, payload: DisputeClaimSettlementPayload) =>
    clientApi<ClaimSettlementItem>(`/insurance/settlements/${id}/mark-failed`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  disputeClaimSettlement: async (id: string, payload: DisputeClaimSettlementPayload) =>
    clientApi<ClaimSettlementItem>(`/insurance/settlements/${id}/dispute`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  cancelClaimSettlement: async (id: string) =>
    clientApi<ClaimSettlementItem>(`/insurance/settlements/${id}/cancel`, {
      method: "POST",
    }),

  syncVingsClaimSettlement: async (id: string) =>
    clientApi<ClaimSettlementItem>(`/insurance/settlements/${id}/vings-sync`, {
      method: "POST",
      body: JSON.stringify({}),
    }),

  createClaimSettlementFromClaim: async (
    claimType: "CASHLESS_CLAIM" | "REIMBURSEMENT_CLAIM",
    claimId: string,
  ) =>
    clientApi<ClaimSettlementItem>(
      `/insurance/settlements/from-claim/${claimType}/${claimId}`,
      {
        method: "POST",
        body: JSON.stringify({}),
      },
    ),

  syncVingsSettlementFromClaim: async (
    claimType: "CASHLESS_CLAIM" | "REIMBURSEMENT_CLAIM",
    claimId: string,
  ) =>
    clientApi<ClaimSettlementItem>(
      `/insurance/settlements/from-claim/${claimType}/${claimId}/vings-sync`,
      {
        method: "POST",
        body: JSON.stringify({}),
      },
    ),

  getClaimSettlementPdfUrl: (id: string) =>
    `/api/v1/insurance/settlements/${id}/pdf`,

  listPaymentReconciliations: async (input: PaymentReconciliationListInput) =>
    clientPaginatedApi<PaymentReconciliationItem>(
      `/insurance/reconciliations${buildPaymentReconciliationListQuery(input)}`,
      { cache: "no-store" },
    ) as Promise<PaymentReconciliationListResponse>,

  getPaymentReconciliation: async (id: string) =>
    clientApi<PaymentReconciliationItem>(`/insurance/reconciliations/${id}`),

  createPaymentReconciliation: async (payload: PaymentReconciliationPayload) =>
    clientApi<PaymentReconciliationItem>("/insurance/reconciliations", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  deletePaymentReconciliation: async (id: string) =>
    clientApi<PaymentReconciliationItem>(`/insurance/reconciliations/${id}`, {
      method: "DELETE",
    }),

  reconcilePayment: async (id: string, payload: ReconcilePaymentPayload) =>
    clientApi<PaymentReconciliationItem>(`/insurance/reconciliations/${id}/reconcile`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  disputePaymentReconciliation: async (
    id: string,
    payload: DisputePaymentReconciliationPayload,
  ) =>
    clientApi<PaymentReconciliationItem>(`/insurance/reconciliations/${id}/dispute`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  autoReconcilePaymentFromSettlement: async (settlementId: string) =>
    clientApi<PaymentReconciliationItem>(
      `/insurance/reconciliations/auto-reconcile/${settlementId}`,
      {
        method: "POST",
        body: JSON.stringify({}),
      },
    ),

  listInsuranceSlaRules: async (input: InsuranceMasterListInput) =>
    clientPaginatedApi<InsuranceSlaRuleItem>(
      `/insurance/sla-rules${buildListQuery(input)}`,
      { cache: "no-store" },
    ) as Promise<InsuranceSlaRuleListResponse>,

  createInsuranceSlaRule: async (payload: InsuranceSlaRulePayload) =>
    clientApi<InsuranceSlaRuleItem>("/insurance/sla-rules", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateInsuranceSlaRule: async (id: string, payload: InsuranceSlaRulePayload) =>
    clientApi<InsuranceSlaRuleItem>(`/insurance/sla-rules/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteInsuranceSlaRule: async (id: string) =>
    clientApi<InsuranceSlaRuleItem>(`/insurance/sla-rules/${id}`, {
      method: "DELETE",
    }),

  listInsuranceDocuments: async (input: InsuranceDocumentListInput) =>
    clientPaginatedApi<InsuranceDocumentItem>(
      `/insurance/documents${buildInsuranceDocumentListQuery(input)}`,
      { cache: "no-store" },
    ) as Promise<InsuranceDocumentListResponse>,

  uploadInsuranceDocument: async (params: {
    branchId: string;
    entityType: string;
    entityId: string;
    documentType: string;
    file: File;
  }) => {
    const formData = new FormData();
    formData.set("branchId", params.branchId);
    formData.set("entityType", params.entityType);
    formData.set("entityId", params.entityId);
    formData.set("documentType", params.documentType);
    formData.set("file", params.file);
    return clientApi<InsuranceDocumentItem>("/insurance/documents", {
      method: "POST",
      body: formData,
    });
  },

  verifyInsuranceDocument: async (id: string, payload: VerifyInsuranceDocumentPayload) =>
    clientApi<InsuranceDocumentItem>(`/insurance/documents/${id}/verify`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  deleteInsuranceDocument: async (id: string) =>
    clientApi<InsuranceDocumentItem>(`/insurance/documents/${id}`, {
      method: "DELETE",
    }),

  syncInsuranceDocumentToVings: async (id: string) =>
    clientApi<InsuranceDocumentItem>(`/insurance/documents/${id}/sync-vings`, {
      method: "POST",
    }),

  getInsuranceDocumentDownloadUrl: (id: string) =>
    `/api/v1/insurance/documents/${id}/download`,

  lookupSettledSettlements: async (limit = 100) => {
    const response = await insuranceMastersService.listClaimSettlements({
      status: "SETTLED",
      page: 1,
      pageSize: limit,
    });
    return response.data;
  },

  // Small, unpaginated helper for populating select dropdowns (Create Claim
  // form) with only the active records, without a manual pagination UI.
  lookupActiveClaimTypes: async (limit = 50) => {
    const response = await insuranceMastersService.listClaimTypes({
      status: "Active",
      page: 1,
      pageSize: limit,
    });
    return response.data;
  },

  lookupActiveInsuranceProviderTypes: async (limit = 50) => {
    const response = await insuranceMastersService.listInsuranceProviderTypes({
      status: "Active",
      page: 1,
      pageSize: limit,
    });
    return response.data;
  },

  lookupActiveInsuranceProviders: async (limit = 50) => {
    const response = await insuranceMastersService.listInsuranceProviders({
      status: "Active",
      page: 1,
      pageSize: limit,
    });
    return response.data;
  },

  lookupActiveTpas: async (limit = 50) => {
    const response = await insuranceMastersService.listTpas({
      status: "Active",
      page: 1,
      pageSize: limit,
    });
    return response.data;
  },

  lookupActivePolicies: async (limit = 50) => {
    const response = await insuranceMastersService.listPolicies({
      status: "Active",
      page: 1,
      pageSize: limit,
    });
    return response.data;
  },

  lookupActivePatientInsuranceLinks: async (limit = 50) => {
    const response = await insuranceMastersService.listPatientInsuranceLinks({
      status: "Active",
      page: 1,
      pageSize: limit,
    });
    return response.data;
  },

  lookupSettleableClaims: async (limit = 100) => {
    const [cashlessApproved, cashlessPartial, reimbApproved, reimbPartial] =
      await Promise.all([
        insuranceMastersService.listCashlessClaims({
          status: "APPROVED",
          page: 1,
          pageSize: limit,
        }),
        insuranceMastersService.listCashlessClaims({
          status: "PARTIALLY_APPROVED",
          page: 1,
          pageSize: limit,
        }),
        insuranceMastersService.listReimbursementClaims({
          status: "APPROVED",
          page: 1,
          pageSize: limit,
        }),
        insuranceMastersService.listReimbursementClaims({
          status: "PARTIALLY_APPROVED",
          page: 1,
          pageSize: limit,
        }),
      ]);
    const cashless = [...cashlessApproved.data, ...cashlessPartial.data].map((item) => ({
      id: item.id,
      claimType: "CASHLESS_CLAIM" as const,
      label: `${item.claimNumber} · ${item.patientName ?? ""}`,
      claimedAmount: item.approvedAmount ?? item.requestedAmount,
    }));
    const reimbursement = [...reimbApproved.data, ...reimbPartial.data].map((item) => ({
      id: item.id,
      claimType: "REIMBURSEMENT_CLAIM" as const,
      label: `${item.claimNumber} · ${item.patientName ?? ""}`,
      claimedAmount: item.approvedAmount ?? item.claimedAmount,
    }));
    return [...cashless, ...reimbursement];
  },

  lookupApprovedPreAuthorizations: async (limit = 50) => {
    const [approved, partiallyApproved] = await Promise.all([
      insuranceMastersService.listPreAuthorizations({
        status: "APPROVED",
        page: 1,
        pageSize: limit,
      }),
      insuranceMastersService.listPreAuthorizations({
        status: "PARTIALLY_APPROVED",
        page: 1,
        pageSize: limit,
      }),
    ]);
    return [...approved.data, ...partiallyApproved.data];
  },
};
