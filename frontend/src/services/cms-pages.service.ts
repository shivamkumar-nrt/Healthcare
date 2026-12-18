import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import { revalidateCmsFrontendCache } from "./cms-cache.service";
import type {
  ApiOperationData,
  ApiOperationPaginated,
  ApiOperationRequest,
} from "@/types/openapi.helpers";

type CmsPagesListResponse = ApiOperationPaginated<"CmsPagesController_listPages">;
export type CmsPageItem = ApiOperationData<"CmsPagesController_getPageById">;
export type CreateCmsPagePayload = ApiOperationRequest<"CmsPagesController_createPage">;
export type UpdateCmsPagePayload = ApiOperationRequest<"CmsPagesController_updatePage">;
type DeleteCmsPageResponse = ApiOperationData<"CmsPagesController_deletePage">;

export interface CmsPagesFilters {
  search?: string;
  status?: string;
}

export interface CmsPagesPagination {
  page?: number;
  pageSize?: number;
}

export interface CmsPagesSort {
  field:
    | "title"
    | "slug"
    | "status"
    | "wordCount"
    | "viewsCount"
    | "updatedAt"
    | "createdAt";
  direction: "ASC" | "DESC";
}

export const cmsPagesService = {
  getPages: async (
    filters: CmsPagesFilters = {},
    pagination: CmsPagesPagination = {},
    sort?: CmsPagesSort,
  ): Promise<CmsPagesListResponse> => {
    const params = new URLSearchParams();
    if (filters.search?.trim()) {
      params.set("search", filters.search.trim());
    }
    if (filters.status && filters.status !== "all") {
      params.set("filter.status", `$eq:${filters.status}`);
    }

    params.set("page", String(pagination.page ?? 1));
    params.set("limit", String(pagination.pageSize ?? 10));
    params.append(
      "sortBy",
      `${sort?.field ?? "updatedAt"}:${sort?.direction ?? "DESC"}`,
    );

    const query = params.toString();
    const endpoint = query
      ? `${ApiEndpoints.CmsPages.List}?${query}`
      : ApiEndpoints.CmsPages.List;

    return clientPaginatedApi<CmsPageItem>(endpoint) as Promise<CmsPagesListResponse>;
  },

  getPageById: async (id: string): Promise<CmsPageItem> => {
    return clientApi<CmsPageItem>(ApiEndpoints.CmsPages.ById(id));
  },

  createPage: async (payload: CreateCmsPagePayload): Promise<CmsPageItem> => {
    const page = await clientApi<CmsPageItem>(ApiEndpoints.CmsPages.List, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    void revalidateCmsFrontendCache();
    return page;
  },

  updatePage: async (
    id: string,
    payload: UpdateCmsPagePayload,
  ): Promise<CmsPageItem> => {
    const page = await clientApi<CmsPageItem>(ApiEndpoints.CmsPages.ById(id), {
      method: "PUT",
      body: JSON.stringify(payload),
    });
    void revalidateCmsFrontendCache();
    return page;
  },

  deletePage: async (id: string): Promise<DeleteCmsPageResponse> => {
    const result = await clientApi<DeleteCmsPageResponse>(ApiEndpoints.CmsPages.ById(id), {
      method: "DELETE",
    });
    void revalidateCmsFrontendCache();
    return result;
  },
};
