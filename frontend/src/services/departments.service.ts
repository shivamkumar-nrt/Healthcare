import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type { SimpleImportResult } from "@/components/tenant/features/imports/SimpleImportDialog";
import type {
  ApiOperationData,
  ApiOperationPaginated,
  ApiOperationRequest,
} from "@/types/openapi.helpers";

export type DepartmentItem =
  ApiOperationData<"TenantDepartmentsController_getDepartment">;
type DepartmentsListResponse =
  ApiOperationPaginated<"TenantDepartmentsController_listDepartments">;
export type DepartmentPayload =
  ApiOperationRequest<"TenantDepartmentsController_createDepartment">;
export type DepartmentsSummary =
  ApiOperationData<"TenantDepartmentsController_getSummary">;
export type DepartmentOption = Pick<
  DepartmentItem,
  "id" | "name" | "code" | "isActive"
>;

type ImportTemplateResponse = {
  fileName: string;
  contentType: string;
  base64: string;
};

function downloadBase64File(response: ImportTemplateResponse) {
  const link = document.createElement("a");
  link.href = `data:${response.contentType};base64,${response.base64}`;
  link.download = response.fileName;
  document.body.append(link);
  link.click();
  link.remove();
}

export interface ListDepartmentsFilters {
  search?: string;
  type?: "all" | "Clinical" | "Non-Clinical" | "Support";
  status?: "all" | "Active" | "Inactive";
}

export interface ListDepartmentsPagination {
  page?: number;
  pageSize?: number;
}

export interface ListDepartmentsSort {
  field:
    | "name"
    | "code"
    | "type"
    | "headDoctorName"
    | "floor"
    | "isActive"
    | "createdAt"
    | "updatedAt";
  direction: "ASC" | "DESC";
}

const buildListQuery = (
  filters: ListDepartmentsFilters = {},
  pagination: ListDepartmentsPagination = {},
  sort?: ListDepartmentsSort,
) => {
  const query = new URLSearchParams();

  if (filters.search?.trim()) {
    query.set("search", filters.search.trim());
  }
  if (filters.type && filters.type !== "all") {
    query.set("filter.type", `$eq:${filters.type}`);
  }
  if (filters.status === "Active") {
    query.set("filter.isActive", "$eq:true");
  } else if (filters.status === "Inactive") {
    query.set("filter.isActive", "$eq:false");
  }

  query.set("page", String(pagination.page ?? 1));
  query.set("limit", String(pagination.pageSize ?? 10));
  query.append(
    "sortBy",
    `${sort?.field ?? "name"}:${sort?.direction ?? "ASC"}`,
  );

  const queryString = query.toString();
  return queryString ? `?${queryString}` : "";
};

export const departmentsService = {
  getDepartmentOptions: async (): Promise<DepartmentOption[]> =>
    clientApi<DepartmentOption[]>("/departments/meta/options", {
      cache: "no-store",
    }),

  listDepartments: async (
    filters: ListDepartmentsFilters = {},
    pagination: ListDepartmentsPagination = {},
    sort?: ListDepartmentsSort,
  ): Promise<DepartmentsListResponse> =>
    clientPaginatedApi<DepartmentItem>(
      `/departments${buildListQuery(filters, pagination, sort)}`,
      { cache: "no-store" },
    ) as Promise<DepartmentsListResponse>,

  getSummary: async (): Promise<DepartmentsSummary> =>
    clientApi<DepartmentsSummary>("/departments/summary", {
      cache: "no-store",
    }),

  getDepartmentById: async (id: string): Promise<DepartmentItem> =>
    clientApi<DepartmentItem>(`/departments/${id}`, { cache: "no-store" }),

  createDepartment: async (
    payload: DepartmentPayload,
  ): Promise<DepartmentItem> =>
    clientApi<DepartmentItem>("/departments", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateDepartment: async (
    id: string,
    payload: DepartmentPayload,
  ): Promise<DepartmentItem> =>
    clientApi<DepartmentItem>(`/departments/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteDepartment: async (id: string): Promise<DepartmentItem> =>
    clientApi<DepartmentItem>(`/departments/${id}`, {
      method: "DELETE",
    }),

  downloadImportTemplate: async (format: "csv" | "xlsx" = "csv") => {
    const response = await clientApi<ImportTemplateResponse>(
      `/departments/import-template?format=${format}`,
      { cache: "no-store" },
    );
    downloadBase64File(response);
  },

  importDepartments: async (file: File): Promise<SimpleImportResult> => {
    const formData = new FormData();
    formData.append("file", file);
    return clientApi<SimpleImportResult>("/departments/import", {
      method: "POST",
      body: formData,
    });
  },
};
