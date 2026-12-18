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
import {
  buildProcedureCatalogListQuery,
  buildProcedureEquipmentSuggestionsQuery,
  buildProcedureMaterialSuggestionsQuery,
  type ProcedureCatalogFilters,
  type ProcedureCatalogPagination,
  type ProcedureCatalogSort,
} from "@/components/tenant/features/procedures/procedure-catalog.helpers";

type GeneratedProcedureCatalogListResponse =
  ApiOperationPaginated<"TenantProcedureCatalogController_listProcedures">;
/**
 * The catalogue settings a procedure shares with a consultation service are
 * intersected in rather than read from the generated spec, which lags a schema
 * change until `generate:api-types` is re-run against a live backend. See the
 * same note in `consultation-services.service.ts`.
 */
/**
 * A default row every clinic gets ("aesthetic-consultation"): it cannot be
 * deleted and belongs to no department. Not yet in the generated types.
 */
export type ProcedureCatalogSystemFields = {
  systemKey?: string | null;
};

export type ProcedureCatalogListItem =
  GeneratedProcedureCatalogListResponse["data"][number] &
    ServiceCatalogueSettings &
    ProcedureCatalogSystemFields;
type ProcedureCatalogListResponse = Omit<
  GeneratedProcedureCatalogListResponse,
  "data"
> & { data: ProcedureCatalogListItem[] };
export type ProcedureCatalogDetail =
  ApiOperationData<"TenantProcedureCatalogController_getProcedure"> &
    ServiceCatalogueSettings;
export type ProcedureCatalogSummary =
  ApiOperationData<"TenantProcedureCatalogController_getSummary">;
/**
 * The service-catalogue settings block is optional on a write — every field in
 * it carries a server default. Those keys are dropped from the generated request
 * type before the intersection, because the generator marks a defaulted property
 * as required and an intersection would otherwise keep it required, forcing
 * callers to resend settings they never edited.
 */
export type ProcedureCatalogPayload = Omit<
  ApiOperationRequest<"TenantProcedureCatalogController_createProcedure">,
  keyof ServiceCatalogueSettingsInput
> &
  ServiceCatalogueSettingsInput;
/** The same treatment for an update, which accepts the identical body. */
export type ProcedureCatalogUpdatePayload = Omit<
  ApiOperationRequest<"TenantProcedureCatalogController_updateProcedure">,
  keyof ServiceCatalogueSettingsInput
> &
  ServiceCatalogueSettingsInput;
export type ProcedureCatalogStatusPayload =
  ApiOperationRequest<"TenantProcedureCatalogController_updateProcedureStatus">;
export type ProcedureCatalogSessionsPayload =
  ApiOperationRequest<"TenantProcedureCatalogController_updateProcedureSessions">;
export type ProcedureCatalogSession =
  ProcedureCatalogDetail["sessions"][number];
export type ProcedureCatalogMaterialSuggestion =
  ApiOperationData<"TenantProcedureCatalogController_getMaterialSuggestions">[number];
export type ProcedureCatalogEquipmentSuggestion =
  ApiOperationData<"TenantProcedureCatalogController_getEquipmentSuggestions">[number];
type ProcedureCatalogExportResponse =
  ApiOperationData<"TenantProcedureCatalogController_exportProcedures">;

function downloadBase64File(
  fileName: string,
  contentType: string,
  base64: string,
) {
  const link = document.createElement("a");
  link.href = `data:${contentType};base64,${base64}`;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export const procedureCatalogService = {
  listProcedures: async (
    filters: ProcedureCatalogFilters = {},
    pagination: ProcedureCatalogPagination = {},
    sort?: ProcedureCatalogSort,
  ): Promise<ProcedureCatalogListResponse> =>
    clientPaginatedApi<ProcedureCatalogListItem>(
      `/procedures/catalog${buildProcedureCatalogListQuery(
        filters,
        pagination,
        sort,
      )}`,
      { cache: "no-store" },
    ) as Promise<ProcedureCatalogListResponse>,

  getSummary: async (): Promise<ProcedureCatalogSummary> =>
    clientApi<ProcedureCatalogSummary>("/procedures/catalog/summary", {
      cache: "no-store",
    }),

  getProcedureById: async (id: string): Promise<ProcedureCatalogDetail> =>
    clientApi<ProcedureCatalogDetail>(`/procedures/catalog/${id}`, {
      cache: "no-store",
    }),

  createProcedure: async (
    payload: ProcedureCatalogPayload,
  ): Promise<ProcedureCatalogDetail> =>
    clientApi<ProcedureCatalogDetail>("/procedures/catalog", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateProcedure: async (
    id: string,
    payload: ProcedureCatalogUpdatePayload,
  ): Promise<ProcedureCatalogDetail> =>
    clientApi<ProcedureCatalogDetail>(`/procedures/catalog/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  updateProcedureStatus: async (
    id: string,
    payload: ProcedureCatalogStatusPayload,
  ): Promise<ProcedureCatalogDetail> =>
    clientApi<ProcedureCatalogDetail>(`/procedures/catalog/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  updateProcedureSessions: async (
    id: string,
    payload: ProcedureCatalogSessionsPayload,
  ): Promise<ProcedureCatalogDetail> =>
    clientApi<ProcedureCatalogDetail>(`/procedures/catalog/${id}/sessions`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  deleteProcedure: async (id: string): Promise<ProcedureCatalogDetail> =>
    clientApi<ProcedureCatalogDetail>(`/procedures/catalog/${id}`, {
      method: "DELETE",
    }),

  getMaterialSuggestions: async (
    input: { search?: string; limit?: number },
  ): Promise<ProcedureCatalogMaterialSuggestion[]> =>
    clientApi<ProcedureCatalogMaterialSuggestion[]>(
      `/procedures/catalog/material-suggestions${buildProcedureMaterialSuggestionsQuery(
        input,
      )}`,
      { cache: "no-store" },
    ),

  getEquipmentSuggestions: async (
    input: { search?: string; limit?: number },
  ): Promise<ProcedureCatalogEquipmentSuggestion[]> =>
    clientApi<ProcedureCatalogEquipmentSuggestion[]>(
      `/procedures/catalog/equipment-suggestions${buildProcedureEquipmentSuggestionsQuery(
        input,
      )}`,
      { cache: "no-store" },
    ),

  exportProcedures: async (
    filters: ProcedureCatalogFilters = {},
    sort?: ProcedureCatalogSort,
  ): Promise<void> => {
    const response = await clientApi<ProcedureCatalogExportResponse>(
      `/procedures/catalog/export${buildProcedureCatalogListQuery(
        filters,
        { page: 1, pageSize: 1000 },
        sort,
      )}`,
      { cache: "no-store" },
    );
    downloadBase64File(
      response.fileName,
      response.contentType,
      response.base64,
    );
  },
};
