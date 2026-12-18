import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type {
  ServiceCatalogueSettings,
  ServiceCatalogueSettingsInput,
} from "@/components/tenant/features/services/service-catalogue.helpers";
import type {
  ApiOperationData,
  ApiOperationPaginated,
  ApiOperationRequest,
} from "@/types/openapi.helpers";

type GeneratedConsultationServiceListResponse =
  ApiOperationPaginated<"TenantConsultationServicesController_listServices">;

/**
 * The catalogue settings are intersected in rather than read from the generated
 * spec: `openapi.generated.ts` is produced by pointing `generate:api-types` at a
 * running backend, so it lags a schema change until someone regenerates it.
 * Declaring the delta here keeps the app type-safe in the meantime, and the
 * intersection stays correct once the generated file catches up.
 */
export type ConsultationServiceItem =
  GeneratedConsultationServiceListResponse["data"][number] &
    ServiceCatalogueSettings & { description?: string | null };
type ConsultationServiceListResponse = Omit<
  GeneratedConsultationServiceListResponse,
  "data"
> & { data: ConsultationServiceItem[] };
export type ConsultationServicePayload =
  ApiOperationRequest<"TenantConsultationServicesController_createService"> &
    ServiceCatalogueSettingsInput & { description?: string | null };
export type ConsultationServiceDetail =
  ApiOperationData<"TenantConsultationServicesController_getService"> &
    ServiceCatalogueSettings & { description?: string | null };

export type ConsultationServiceStatusFilter = "all" | "Active" | "Inactive";

export interface ConsultationServiceListParams {
  search?: string;
  status?: ConsultationServiceStatusFilter;
  page?: number;
  pageSize?: number;
  sort?: { field: string; direction: "ASC" | "DESC" };
  /**
   * Narrows the list to what this branch offers. Booking passes the branch
   * being booked into; the Services master passes nothing and gets the whole
   * catalogue. A service with no branches set is offered at every branch.
   */
  branchId?: string | null;
}

export function buildConsultationServiceListQuery(
  params: ConsultationServiceListParams = {},
) {
  const query = new URLSearchParams();

  if (params.search?.trim()) {
    query.set("search", params.search.trim());
  }
  if (params.status === "Active") {
    query.set("filter.isActive", "$eq:true");
  } else if (params.status === "Inactive") {
    query.set("filter.isActive", "$eq:false");
  }
  if (params.branchId) {
    query.set("branchId", params.branchId);
  }

  query.set("page", String(params.page ?? 1));
  query.set("limit", String(params.pageSize ?? 100));
  query.append(
    "sortBy",
    `${params.sort?.field ?? "name"}:${params.sort?.direction ?? "ASC"}`,
  );

  return `?${query.toString()}`;
}

export const consultationServicesService = {
  listServices: async (
    params: ConsultationServiceListParams = {},
  ): Promise<ConsultationServiceListResponse> =>
    clientPaginatedApi<ConsultationServiceItem>(
      `/consultation-services${buildConsultationServiceListQuery(params)}`,
      { cache: "no-store" },
    ) as Promise<ConsultationServiceListResponse>,

  getServiceById: async (id: string): Promise<ConsultationServiceDetail> =>
    clientApi<ConsultationServiceDetail>(`/consultation-services/${id}`, {
      cache: "no-store",
    }),

  createService: async (
    payload: ConsultationServicePayload,
  ): Promise<ConsultationServiceDetail> =>
    clientApi<ConsultationServiceDetail>("/consultation-services", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateService: async (
    id: string,
    payload: ApiOperationRequest<"TenantConsultationServicesController_updateService"> &
      ServiceCatalogueSettingsInput & { description?: string | null },
  ): Promise<ConsultationServiceDetail> =>
    clientApi<ConsultationServiceDetail>(`/consultation-services/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  updateServiceStatus: async (
    id: string,
    isActive: boolean,
  ): Promise<ConsultationServiceDetail> =>
    clientApi<ConsultationServiceDetail>(
      `/consultation-services/${id}/status`,
      {
        method: "PATCH",
        body: JSON.stringify({ isActive }),
      },
    ),

  deleteService: async (id: string): Promise<void> => {
    await clientApi(`/consultation-services/${id}`, { method: "DELETE" });
  },
};
