"use client";

import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type { SimpleImportResult } from "@/components/tenant/features/imports/SimpleImportDialog";
import type {
  ApiOperationData,
  ApiOperationPaginated,
  ApiOperationRequest,
} from "@/types/openapi.helpers";
import {
  buildDiagnosisLookupQuery,
  buildMedicalMasterListQuery,
  type DiagnosisSort,
  type DiagnosisSourceFilter,
  type MedicalMasterStatusFilter,
  type NamedMedicalMasterSort,
} from "@/components/tenant/features/medical-masters/medical-masters.helpers";

export type DiagnosisMasterItem =
  ApiOperationData<"TenantMedicalMastersController_getDiagnosis">;
type DiagnosisLookupResponse =
  ApiOperationData<"TenantMedicalMastersController_lookupDiagnoses">;
type DiagnosisListResponse =
  ApiOperationPaginated<"TenantMedicalMastersController_listDiagnoses">;
export type NamedMedicalMasterItem =
  ApiOperationData<"TenantMedicalMastersController_getChiefComplaint">;
type NamedMedicalMasterListResponse =
  ApiOperationPaginated<"TenantMedicalMastersController_listChiefComplaints">;
export type NamedMedicalMasterLookupItem = Omit<
  NamedMedicalMasterItem,
  "description"
> & {
  description: string | null;
};
export type NamedMedicalMasterEndpoint =
  | "chief-complaints"
  | "symptoms"
  | "symptom-locations"
  | "symptom-durations"
  | "allergies"
  | "pre-op-checklists"
  | "post-op-instructions";
export type MedicalMasterImportEndpoint =
  | "diagnoses"
  | NamedMedicalMasterEndpoint;

type ImportTemplateResponse = {
  fileName: string;
  contentType: string;
  base64: string;
};

/**
 * `category` / `severeByDefinition` are declared here rather than read from the
 * generated OpenAPI types, which are regenerated against a running backend;
 * they drop out of this block once `generate:api-types` is next run.
 */
export type DiagnosisLookupItem = DiagnosisLookupResponse[number] & {
  category?: string | null;
  severeByDefinition?: boolean;
};
export type DiagnosisMasterPayload =
  ApiOperationRequest<"TenantMedicalMastersController_createDiagnosis">;
export type NamedMedicalMasterPayload =
  ApiOperationRequest<"TenantMedicalMastersController_createChiefComplaint">;

export type DefaultDiagnosisImportItem = {
  id: string;
  code: string;
  description: string;
};

export type DefaultDiagnosisImportPreview = {
  totalSystemCount: number;
  tenantAddedCount: number;
  missingCount: number;
  items: DefaultDiagnosisImportItem[];
};

export type DefaultDiagnosisImportResult = {
  importedCount: number;
  skippedCount: number;
  items: DiagnosisMasterItem[];
};

function normalizeNamedMedicalMasterDescription(
  description: unknown,
): string | null {
  if (typeof description === "string") {
    const trimmedDescription = description.trim();
    return trimmedDescription || null;
  }

  return null;
}

function downloadBase64File(response: ImportTemplateResponse) {
  const link = document.createElement("a");
  link.href = `data:${response.contentType};base64,${response.base64}`;
  link.download = response.fileName;
  document.body.append(link);
  link.click();
  link.remove();
}

export const medicalMastersService = {
  listDiagnoses: async (input: {
    search?: string;
    status?: MedicalMasterStatusFilter;
    source?: DiagnosisSourceFilter;
    page?: number;
    pageSize?: number;
    sort?: DiagnosisSort;
  }) =>
    clientPaginatedApi<DiagnosisMasterItem>(
      `/medical-masters/diagnoses${buildMedicalMasterListQuery(input)}`,
      { cache: "no-store" },
    ) as Promise<DiagnosisListResponse>,

  lookupDiagnoses: async (input: { search?: string; limit?: number }) =>
    clientApi<DiagnosisLookupItem[]>(
      `/medical-masters/diagnoses/lookup${buildDiagnosisLookupQuery(input)}`,
      { cache: "no-store" },
    ),

  createDiagnosis: async (payload: DiagnosisMasterPayload) =>
    clientApi<DiagnosisMasterItem>("/medical-masters/diagnoses", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateDiagnosis: async (id: string, payload: DiagnosisMasterPayload) =>
    clientApi<DiagnosisMasterItem>(`/medical-masters/diagnoses/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteDiagnosis: async (id: string) =>
    clientApi<DiagnosisMasterItem>(`/medical-masters/diagnoses/${id}`, {
      method: "DELETE",
    }),

  getDefaultDiagnosisImportPreview: async () =>
    clientApi<DefaultDiagnosisImportPreview>(
      "/medical-masters/diagnoses/default-icds",
      { cache: "no-store" },
    ),

  importDefaultDiagnoses: async (systemDiagnosisIds: string[]) =>
    clientApi<DefaultDiagnosisImportResult>(
      "/medical-masters/diagnoses/default-icds/import",
      {
        method: "POST",
        body: JSON.stringify({ systemDiagnosisIds }),
      },
    ),

  listNamedMaster: async (
    endpoint: NamedMedicalMasterEndpoint,
    input: {
      search?: string;
      status?: MedicalMasterStatusFilter;
      page?: number;
      pageSize?: number;
      sort?: NamedMedicalMasterSort;
    },
  ) =>
    clientPaginatedApi<NamedMedicalMasterItem>(
      `/medical-masters/${endpoint}${buildMedicalMasterListQuery(input)}`,
      { cache: "no-store" },
    ) as Promise<NamedMedicalMasterListResponse>,

  lookupNamedMaster: async (
    endpoint: NamedMedicalMasterEndpoint,
    input: {
      search?: string;
      limit?: number;
    },
  ) => {
    const response = await medicalMastersService.listNamedMaster(endpoint, {
      search: input.search,
      status: "Active",
      page: 1,
      pageSize: input.limit ?? 8,
    });
    return response.data.map((item) => ({
      ...item,
      description: normalizeNamedMedicalMasterDescription(item.description),
    }));
  },

  createNamedMaster: async (
    endpoint: NamedMedicalMasterEndpoint,
    payload: NamedMedicalMasterPayload,
  ) =>
    clientApi<NamedMedicalMasterItem>(`/medical-masters/${endpoint}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateNamedMaster: async (
    endpoint: NamedMedicalMasterEndpoint,
    id: string,
    payload: NamedMedicalMasterPayload,
  ) =>
    clientApi<NamedMedicalMasterItem>(`/medical-masters/${endpoint}/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteNamedMaster: async (endpoint: NamedMedicalMasterEndpoint, id: string) =>
    clientApi<NamedMedicalMasterItem>(`/medical-masters/${endpoint}/${id}`, {
      method: "DELETE",
    }),

  downloadImportTemplate: async (
    endpoint: MedicalMasterImportEndpoint,
    format: "csv" | "xlsx" = "csv",
  ) => {
    const response = await clientApi<ImportTemplateResponse>(
      `/medical-masters/${endpoint}/import-template?format=${format}`,
      { cache: "no-store" },
    );
    downloadBase64File(response);
  },

  importMasters: async (
    endpoint: MedicalMasterImportEndpoint,
    file: File,
  ): Promise<SimpleImportResult> => {
    const formData = new FormData();
    formData.append("file", file);
    return clientApi<SimpleImportResult>(
      `/medical-masters/${endpoint}/import`,
      {
        method: "POST",
        body: formData,
      },
    );
  },
};
