import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type { PaginatedData } from "@/types/api";

export interface PlanDurationOption {
  durationMonths: number;
  pricePerMonth: number;
}

export interface PlanFeatureEntity {
  id: string;
  featureId: string;
  slug: string;
  title: string;
  description: string | null;
  category: string;
  /** Category display metadata; see `FeatureCategoryFields`. */
  categoryLabel?: string;
  categoryDescription?: string;
  categoryOrder?: number;
  isActive: boolean;
}

export interface PlanEntity {
  id: string;
  name: string;
  description: string | null;
  type: string;
  isActive: boolean;
  tenantId: string | null;
  /** Name of the clinic a custom plan is assigned to. */
  tenantName?: string | null;
  billingCycle: string;
  basePrice: string;
  usersLimit: number;
  branchesLimit: number;
  storageLimitGb: number | null;
  aiCreditsIncluded: string;
  color: string;
  features: PlanFeatureEntity[];
  popularFeatures: string[];
  durationOptions: PlanDurationOption[];
  totalSubscriptions: number;
  totalRevenue: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface PlanFilters {
  search?: string;
  type?: string;
  status?: "all" | "active" | "inactive";
}

export interface PlanPaginationParams {
  page?: number;
  pageSize?: number;
}

export interface PlanSort {
  field: "name" | "type" | "isActive" | "createdAt" | "basePrice";
  direction: "ASC" | "DESC";
}

export interface UpsertPlanPayload {
  name: string;
  description?: string;
  type?: string;
  isActive?: boolean;
  tenantId?: string | null;
  /** Platform admin: the clinic a custom plan is for (validated server-side). */
  assignedTenantId?: string | null;
  billingCycle?: string;
  basePrice?: number;
  usersLimit?: number;
  branchesLimit?: number;
  storageLimitGb?: number | null;
  aiCreditsIncluded?: number;
  color?: string;
  featureIds?: string[];
  popularFeatures?: string[];
  durationOptions?: PlanDurationOption[];
  totalSubscriptions?: number;
  totalRevenue?: number;
  /** On edit: also give tenants already on the plan what the edit adds. */
  applyToExistingSubscribers?: boolean;
  removeFromExistingSubscribers?: boolean;
}

const sanitizePlanWritePayload = <T extends Partial<UpsertPlanPayload>>(
  payload: T,
): Omit<T, "tenantId"> => {
  // Backend derives tenant ownership from authenticated context, so tenantId from client must be stripped.
  const rest = { ...payload };
  delete (rest as Partial<UpsertPlanPayload>).tenantId;
  return rest as Omit<T, "tenantId">;
};

export const plansService = {
  getPublicPlans: async (): Promise<PlanEntity[]> => {
    try {
      return await clientApi<PlanEntity[]>(ApiEndpoints.Plans.Public);
    } catch {
      try {
        return await clientApi<PlanEntity[]>("/plans/public");
      } catch {
        const fallback = await clientPaginatedApi<PlanEntity>(
          "/plans?filter.isActive=$eq:true&page=1&limit=100&sortBy=basePrice:ASC",
        );
        return fallback.data;
      }
    }
  },

  getPlans: async (
    filters: PlanFilters = {},
    pagination: PlanPaginationParams = {},
    sort?: PlanSort,
  ): Promise<PaginatedData<PlanEntity>> => {
    const params = new URLSearchParams();
    if (filters.search?.trim()) {
      params.set("search", filters.search.trim());
    }
    if (filters.type && filters.type !== "all") {
      params.set("filter.type", `$eq:${filters.type}`);
    }
    if (filters.status === "active") {
      params.set("filter.isActive", "$eq:true");
    } else if (filters.status === "inactive") {
      params.set("filter.isActive", "$eq:false");
    }

    params.set("page", String(pagination.page ?? 1));
    params.set("limit", String(pagination.pageSize ?? 10));
    params.append("sortBy", `${sort?.field ?? "createdAt"}:${sort?.direction ?? "DESC"}`);

    const query = params.toString();
    const endpoint = query
      ? `${ApiEndpoints.Plans.List}?${query}`
      : ApiEndpoints.Plans.List;

    return clientPaginatedApi<PlanEntity>(endpoint);
  },

  getPlanById: async (id: string): Promise<PlanEntity> => {
    return clientApi<PlanEntity>(ApiEndpoints.Plans.ById(id));
  },

  createPlan: async (payload: UpsertPlanPayload): Promise<PlanEntity> => {
    const safePayload = sanitizePlanWritePayload(payload);
    return clientApi<PlanEntity>(ApiEndpoints.Plans.List, {
      method: "POST",
      body: JSON.stringify(safePayload),
    });
  },

  updatePlan: async (
    id: string,
    payload: Partial<UpsertPlanPayload>,
  ): Promise<
    PlanEntity & {
      existingSubscribersUpdated?: number;
      featuresRemovedFromSubscribers?: number;
    }
  > => {
    const safePayload = sanitizePlanWritePayload(payload);
    return clientApi<
      PlanEntity & {
        existingSubscribersUpdated?: number;
        featuresRemovedFromSubscribers?: number;
      }
    >(
      ApiEndpoints.Plans.ById(id),
      {
        method: "PUT",
        body: JSON.stringify(safePayload),
      },
    );
  },

  deletePlan: async (id: string): Promise<PlanEntity> => {
    return clientApi<PlanEntity>(ApiEndpoints.Plans.ById(id), {
      method: "DELETE",
    });
  },
};
