import { ApiEndpoints } from "@/config/api";
import {
  buildClientApiUrl,
  clientApi,
  clientPaginatedApi,
} from "@/lib/client-api";
import { withQuery } from "@/components/tenant/features/blood-bank/blood-bank.helpers";
import type {
  ApiOperationData,
  ApiOperationPaginated,
  ApiOperationRequest,
} from "@/types/openapi.helpers";

export type BloodBankCollection =
  ApiOperationData<"TenantBloodBankCollectionsController_get">;
export type BloodBankCollectionList =
  ApiOperationPaginated<"TenantBloodBankCollectionsController_list">;
export type CreateBloodBankCollectionPayload =
  ApiOperationRequest<"TenantBloodBankCollectionsController_create">;
export type BloodBankDonorEligibilityCheck =
  ApiOperationData<"BloodBankDonorsController_eligibilityCheck">;
export type BloodBankAssessment = ApiOperationPaginated<"BloodBankEligibilityController_list">["data"][number];
export type BloodBankQrLabel = ApiOperationData<"TenantBloodBankQrController_unitLabel">;
export type BloodBankLabelPrinted =
  ApiOperationData<"TenantBloodBankQrController_unitLabelPrinted">;

export const bloodBankCollectionsService = {
  list: (query: string) =>
    clientPaginatedApi<BloodBankCollectionList["data"][number]>(
      withQuery(ApiEndpoints.BloodBank.Collections, query),
    ),

  get: (id: string) =>
    clientApi<BloodBankCollection>(ApiEndpoints.BloodBank.CollectionById(id)),

  create: (payload: CreateBloodBankCollectionPayload) =>
    clientApi<BloodBankCollection>(ApiEndpoints.BloodBank.Collections, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  complete: (id: string) =>
    clientApi<BloodBankCollection>(
      ApiEndpoints.BloodBank.CollectionComplete(id),
      { method: "POST" },
    ),

  abort: (id: string, reason: string) =>
    clientApi<BloodBankCollection>(ApiEndpoints.BloodBank.CollectionAbort(id), {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  eligibilityCheck: (
    donorId: string,
    params: { bloodBankId: string; donationType?: string },
  ) => {
    const search = new URLSearchParams({ bloodBankId: params.bloodBankId });
    if (params.donationType) search.set("donationType", params.donationType);
    return clientApi<BloodBankDonorEligibilityCheck>(
      withQuery(
        ApiEndpoints.BloodBank.DonorEligibilityCheck(donorId),
        search.toString(),
      ),
    );
  },

  /** ELIGIBLE assessments of one donor, newest first; used/expired ones are dropped by the caller. */
  listEligibleAssessments: (donorId: string) => {
    const search = new URLSearchParams({
      limit: "50",
      sortBy: "assessedAt:DESC",
    });
    search.append("filter.donorId", `$eq:${donorId}`);
    search.append("filter.status", "$eq:ELIGIBLE");
    return clientPaginatedApi<BloodBankAssessment>(
      withQuery(ApiEndpoints.BloodBank.Assessments, search.toString()),
    );
  },

  getUnitLabel: (unitId: string) =>
    clientApi<BloodBankQrLabel>(ApiEndpoints.BloodBank.QrUnit(unitId)),

  markLabelPrinted: (unitId: string) =>
    clientApi<BloodBankLabelPrinted>(
      ApiEndpoints.BloodBank.QrUnitLabelPrinted(unitId),
      { method: "POST" },
    ),

  openLabelPdf: (unitId: string) => {
    window.open(
      buildClientApiUrl(ApiEndpoints.BloodBank.QrUnitLabelPdf(unitId)),
      "_blank",
      "noopener,noreferrer",
    );
  },
};
