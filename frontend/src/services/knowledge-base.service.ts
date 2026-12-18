import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type {
  ApiOperationData,
  ApiOperationPaginated,
  ApiOperationRequest,
} from "@/types/openapi.helpers";

type KnowledgeBaseListResponse =
  ApiOperationPaginated<"KnowledgeBaseController_listArticles">;
export type KnowledgeBaseArticleItem =
  ApiOperationData<"KnowledgeBaseController_getArticleById">;
export type CreateKnowledgeBaseArticlePayload = ApiOperationRequest<
  "KnowledgeBaseController_createArticle"
>;
export type UpdateKnowledgeBaseArticlePayload = ApiOperationRequest<
  "KnowledgeBaseController_updateArticle"
>;
type DeleteKnowledgeBaseArticleResponse = ApiOperationData<
  "KnowledgeBaseController_deleteArticle"
>;

export interface KnowledgeBaseFilters {
  search?: string;
  status?: string;
  category?: string;
}

export interface KnowledgeBasePagination {
  page?: number;
  pageSize?: number;
}

export interface KnowledgeBaseSort {
  field:
    | "articleNumber"
    | "title"
    | "category"
    | "status"
    | "viewsCount"
    | "helpfulCount"
    | "notHelpfulCount"
    | "updatedAt"
    | "createdAt";
  direction: "ASC" | "DESC";
}

export const knowledgeBaseService = {
  getArticles: async (
    filters: KnowledgeBaseFilters = {},
    pagination: KnowledgeBasePagination = {},
    sort?: KnowledgeBaseSort,
  ): Promise<KnowledgeBaseListResponse> => {
    const params = new URLSearchParams();
    if (filters.search?.trim()) {
      params.set("search", filters.search.trim());
    }
    if (filters.status && filters.status !== "all") {
      params.set("filter.status", `$eq:${filters.status}`);
    }
    if (filters.category && filters.category !== "all") {
      params.set("filter.category", `$eq:${filters.category}`);
    }

    params.set("page", String(pagination.page ?? 1));
    params.set("limit", String(pagination.pageSize ?? 10));
    params.append(
      "sortBy",
      `${sort?.field ?? "updatedAt"}:${sort?.direction ?? "DESC"}`,
    );

    const query = params.toString();
    const endpoint = query
      ? `${ApiEndpoints.KnowledgeBase.List}?${query}`
      : ApiEndpoints.KnowledgeBase.List;

    return clientPaginatedApi<KnowledgeBaseArticleItem>(
      endpoint,
    ) as Promise<KnowledgeBaseListResponse>;
  },

  getArticleById: async (id: string): Promise<KnowledgeBaseArticleItem> => {
    return clientApi<KnowledgeBaseArticleItem>(ApiEndpoints.KnowledgeBase.ById(id));
  },

  createArticle: async (
    payload: CreateKnowledgeBaseArticlePayload,
  ): Promise<KnowledgeBaseArticleItem> => {
    return clientApi<KnowledgeBaseArticleItem>(ApiEndpoints.KnowledgeBase.List, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateArticle: async (
    id: string,
    payload: UpdateKnowledgeBaseArticlePayload,
  ): Promise<KnowledgeBaseArticleItem> => {
    return clientApi<KnowledgeBaseArticleItem>(ApiEndpoints.KnowledgeBase.ById(id), {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  deleteArticle: async (
    id: string,
  ): Promise<DeleteKnowledgeBaseArticleResponse> => {
    return clientApi<DeleteKnowledgeBaseArticleResponse>(
      ApiEndpoints.KnowledgeBase.ById(id),
      {
        method: "DELETE",
      },
    );
  },

  submitFeedback: async (
    id: string,
    helpful: boolean,
  ): Promise<{ helpfulCount: number; notHelpfulCount: number }> => {
    return clientApi<{ helpfulCount: number; notHelpfulCount: number }>(
      ApiEndpoints.KnowledgeBase.Feedback(id),
      {
        method: "POST",
        body: JSON.stringify({ helpful }),
      },
    );
  },
};
