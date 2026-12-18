import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import { ApiEndpoints } from "@/config/api";
import type {
  ApiOperationData,
  ApiOperationPaginated,
  ApiOperationRequest,
} from "@/types/openapi.helpers";

type FeaturesListResponse = ApiOperationPaginated<"FeaturesController_listFeatures">;

/**
 * Category display metadata the API sends alongside every feature.
 *
 * Declared optional here rather than waiting on `npm run generate:api-types`,
 * which needs a running backend. Once the spec is regenerated these fields land
 * in `openapi.generated.ts` as required and this intersection becomes a no-op.
 */
export interface FeatureCategoryFields {
  categoryLabel?: string;
  categoryDescription?: string;
  categoryOrder?: number;
}

export type FeatureEntity = FeaturesListResponse["data"][number] &
  FeatureCategoryFields;

export interface FeatureFilters {
  search?: string;
  category?: string;
  status?: "all" | "active" | "inactive";
}

export type UpdateFeaturePayload = ApiOperationRequest<"FeaturesController_updateFeature">;

export interface FeaturePaginationParams {
  page?: number;
  pageSize?: number;
}

export interface FeatureSort {
  field: "title" | "category" | "createdAt" | "isActive" | "slug";
  direction: "ASC" | "DESC";
}

export const featuresService = {
  getFeatures: async (
    filters: FeatureFilters = {},
    pagination: FeaturePaginationParams = {},
    sort?: FeatureSort,
  ): Promise<FeaturesListResponse> => {
    const params = new URLSearchParams();
    if (filters.search?.trim()) {
      params.set("search", filters.search.trim());
    }
    if (filters.category && filters.category !== "all") {
      params.set("filter.category", `$eq:${filters.category}`);
    }
    if (filters.status === "active") {
      params.set("filter.isActive", "$eq:true");
    } else if (filters.status === "inactive") {
      params.set("filter.isActive", "$eq:false");
    }
    params.set("page", String(pagination.page ?? 1));
    params.set("limit", String(pagination.pageSize ?? 10));
    if (sort) {
      params.append("sortBy", `${sort.field}:${sort.direction}`);
    } else {
      params.append("sortBy", "category:ASC");
      params.append("sortBy", "title:ASC");
    }

    const query = params.toString();
    const endpoint = query
      ? `${ApiEndpoints.Features.List}?${query}`
      : ApiEndpoints.Features.List;

    return clientPaginatedApi<FeatureEntity>(endpoint) as Promise<FeaturesListResponse>;
  },

  getCategories: async (): Promise<
    ApiOperationData<"FeaturesController_listCategories">
  > => {
    return clientApi<ApiOperationData<"FeaturesController_listCategories">>(
      ApiEndpoints.Features.Categories,
    );
  },

  updateFeature: async (
    id: string,
    payload: UpdateFeaturePayload,
  ): Promise<ApiOperationData<"FeaturesController_updateFeature">> => {
    return clientApi<ApiOperationData<"FeaturesController_updateFeature">>(
      ApiEndpoints.Features.ById(id),
      {
      method: "PUT",
      body: JSON.stringify(payload),
      },
    );
  },
};
