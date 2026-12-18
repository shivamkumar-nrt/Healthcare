import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type { SimpleImportResult } from "@/components/tenant/features/imports/SimpleImportDialog";
import type {
  ApiOperationData,
  ApiOperationPaginated,
  ApiOperationRequest,
} from "@/types/openapi.helpers";

// TODO: regenerate api types — `patientCount` (QA A224) is added by hand: a
// full regeneration also pulls in every other endpoint changed since the last
// one, which is a change of its own.
export type BranchItem =
  ApiOperationData<"TenantBranchesController_getBranch"> & {
    patientCount?: number;
  };
type BranchesListResponse =
  ApiOperationPaginated<"TenantBranchesController_listBranches">;
export type BranchPayload =
  ApiOperationRequest<"TenantBranchesController_createBranch">;
/**
 * An update sends only what it changes; the API leaves a missing field as it
 * is. Activate / deactivate and "Set as Primary" send just their flag.
 */
export type BranchUpdatePayload = Partial<BranchPayload>;
export type BranchUsage = {
  usedBranches: number;
  branchesLimit: number | null;
  remainingBranches: number | null;
};

export type BranchOption = Pick<
  BranchItem,
  "id" | "name" | "code" | "isPrimary" | "isActive"
> & {
  childTenantSlug?: string | null;
};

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

export interface ListBranchesFilters {
  search?: string;
  type?: "all" | "clinic" | "branch" | "warehouse" | "billing" | "other";
  status?: "all" | "active" | "inactive";
}

export interface ListBranchesPagination {
  page?: number;
  pageSize?: number;
}

export interface ListBranchesSort {
  field:
    | "name"
    | "code"
    | "type"
    | "city"
    | "state"
    | "isPrimary"
    | "isActive"
    | "createdAt"
    | "updatedAt";
  direction: "ASC" | "DESC";
}

const buildListQuery = (
  filters: ListBranchesFilters = {},
  pagination: ListBranchesPagination = {},
  sort?: ListBranchesSort,
) => {
  const query = new URLSearchParams();

  if (filters.search?.trim()) {
    query.set("search", filters.search.trim());
  }
  if (filters.type && filters.type !== "all") {
    query.set("filter.type", `$eq:${filters.type}`);
  }
  if (filters.status === "active") {
    query.set("filter.isActive", "$eq:true");
  } else if (filters.status === "inactive") {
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

export const branchesService = {
  /**
   * How many branches the clinic uses against what its plan allows.
   *
   * Counted from branch rows now, so a branch that is removed gives its
   * allowance back — it used to be counted from tenant rows, which were never
   * deleted, so the number only ever went up.
   */
  getBranchUsage: async (): Promise<BranchUsage> =>
    clientApi<BranchUsage>("/branches/meta/usage", { cache: "no-store" }),

  getBranchOptions: async (): Promise<BranchOption[]> =>
    clientApi<BranchOption[]>("/branches/meta/options", {
      cache: "no-store",
    }),

  listBranches: async (
    filters: ListBranchesFilters = {},
    pagination: ListBranchesPagination = {},
    sort?: ListBranchesSort,
  ): Promise<BranchesListResponse> =>
    clientPaginatedApi<BranchItem>(
      `/branches${buildListQuery(filters, pagination, sort)}`,
      { cache: "no-store" },
    ) as Promise<BranchesListResponse>,

  getBranchById: async (id: string): Promise<BranchItem> =>
    clientApi<BranchItem>(`/branches/${id}`, { cache: "no-store" }),

  createBranch: async (payload: BranchPayload): Promise<BranchItem> =>
    clientApi<BranchItem>("/branches", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateBranch: async (
    id: string,
    payload: BranchUpdatePayload,
  ): Promise<BranchItem> =>
    clientApi<BranchItem>(`/branches/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteBranch: async (id: string): Promise<BranchItem> =>
    clientApi<BranchItem>(`/branches/${id}`, {
      method: "DELETE",
    }),

  downloadImportTemplate: async (format: "csv" | "xlsx" = "csv") => {
    const response = await clientApi<ImportTemplateResponse>(
      `/branches/import-template?format=${format}`,
      { cache: "no-store" },
    );
    downloadBase64File(response);
  },

  importBranches: async (file: File): Promise<SimpleImportResult> => {
    const formData = new FormData();
    formData.append("file", file);
    return clientApi<SimpleImportResult>("/branches/import", {
      method: "POST",
      body: formData,
    });
  },
};
