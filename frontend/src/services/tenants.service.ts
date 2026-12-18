import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type { PaginatedData } from "@/types/api";

export interface TenantOptionEntity {
  id: string;
  name: string;
  slug: string;
  type: string;
  status: string;
}

export interface TenantPlanSummary {
  id: string;
  name: string;
  storageLimitGb: number;
}

export interface TenantProfileData {
  tenantId: string;
  industry: string;
  country: string;
  billingEmail: string;
  notes: string | null;
}

export interface TenantAdminData {
  id: string;
  fullName: string;
  email: string;
  phoneNumber: string | null;
  roleId: string | null;
}

export interface TenantEntity {
  id: string;
  name: string;
  slug: string;
  type: string;
  status: string;
  planId: string | null;
  plan: TenantPlanSummary | null;
  profile: TenantProfileData | null;
  admin: TenantAdminData | null;
  userCount: number;
  /** Latest staff sign-in or session activity; null if nobody has signed in. */
  lastActiveAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTenantPayload {
  tenantName: string;
  slug: string;
  planId: string;
  subscriptionDurationMonths: number;
  subscriptionPaymentStatus: "paid_manual" | "pending_payment";
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  billingEmail: string;
  industry: string;
  country: string;
  notes?: string;
}

export interface UpdateTenantPayload {
  tenantName?: string;
  slug?: string;
  planId?: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  billingEmail?: string;
  industry?: string;
  country?: string;
  notes?: string;
  status?: string;
}

export interface CreateTenantResponse {
  tenant: TenantEntity;
  createdRoles: Array<{ id: string; name: string }>;
  adminUser: TenantAdminData;
  /** Whether the account setup email (clinic link + set password) went out. */
  adminPasswordEmailSent: boolean;
  /** Why it did not, when it did not. */
  adminPasswordEmailError?: string | null;
}

export interface ListTenantsFilters {
  search?: string;
  status?: string;
  industry?: string;
  country?: string;
  planId?: string;
}

export interface ListTenantsPagination {
  page?: number;
  pageSize?: number;
}

export interface ListTenantsSort {
  field: "name" | "slug" | "status" | "createdAt" | "updatedAt";
  direction: "ASC" | "DESC";
}

const buildListQuery = (
  filters: ListTenantsFilters = {},
  pagination: ListTenantsPagination = {},
  sort?: ListTenantsSort,
) => {
  const query = new URLSearchParams();
  if (filters.search?.trim()) query.set("search", filters.search.trim());
  if (filters.status && filters.status !== "all") {
    query.set("filter.status", `$eq:${filters.status}`);
  }
  if (filters.industry && filters.industry !== "all") {
    query.set("filter.profile.industry", `$eq:${filters.industry}`);
  }
  if (filters.country && filters.country !== "all") {
    query.set("filter.profile.country", `$eq:${filters.country}`);
  }
  if (filters.planId && filters.planId !== "all") {
    query.set("filter.planId", `$eq:${filters.planId}`);
  }
  query.set("page", String(pagination.page ?? 1));
  query.set("limit", String(pagination.pageSize ?? 10));
  query.append(
    "sortBy",
    `${sort?.field ?? "createdAt"}:${sort?.direction ?? "DESC"}`,
  );
  return query.toString();
};

export const tenantsService = {
  checkSlugAvailability: async (
    slug: string,
    excludeTenantId?: string,
  ): Promise<boolean> => {
    const normalized = slug.trim().toLowerCase();
    if (!/^[a-z0-9-]+$/.test(normalized)) {
      return false;
    }

    if (normalized === "admin" || normalized === "www") {
      return false;
    }

    if (excludeTenantId) {
      const options = await tenantsService.getTenantOptions(normalized);
      return !options.some((tenant) => {
        if (tenant.id === excludeTenantId) {
          return false;
        }
        return tenant.slug.toLowerCase() === normalized;
      });
    }

    try {
      const params = new URLSearchParams({ slug: normalized });
      const response = await clientApi<{ available: boolean }>(
        `${ApiEndpoints.Tenants.SlugAvailability}?${params.toString()}`,
      );
      return response.available;
    } catch {
      // Onboarding is public and /tenants/options requires auth.
      // If availability API is temporarily unavailable, allow progress and rely on
      // server-side unique slug validation during final tenant creation.
      return true;
    }
  },

  getTenantOptions: async (search = ""): Promise<TenantOptionEntity[]> => {
    const params = new URLSearchParams();
    if (search.trim()) {
      params.set("search", search.trim());
    }

    const query = params.toString();
    const endpoint = query
      ? `${ApiEndpoints.Tenants.Options}?${query}`
      : ApiEndpoints.Tenants.Options;

    return clientApi<TenantOptionEntity[]>(endpoint);
  },

  getTenants: async (
    filters: ListTenantsFilters = {},
    pagination: ListTenantsPagination = {},
    sort?: ListTenantsSort,
  ): Promise<PaginatedData<TenantEntity>> => {
    return clientPaginatedApi<TenantEntity>(
      `${ApiEndpoints.Tenants.List}?${buildListQuery(filters, pagination, sort)}`,
    );
  },

  getTenantById: async (id: string): Promise<TenantEntity> => {
    return clientApi<TenantEntity>(ApiEndpoints.Tenants.ById(id));
  },

  createTenant: async (
    payload: CreateTenantPayload,
  ): Promise<CreateTenantResponse> => {
    return clientApi<CreateTenantResponse>(ApiEndpoints.Tenants.Create, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateTenant: async (
    id: string,
    payload: UpdateTenantPayload,
  ): Promise<TenantEntity> => {
    return clientApi<TenantEntity>(ApiEndpoints.Tenants.ById(id), {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  deleteTenant: async (id: string): Promise<{ deleted: boolean }> => {
    return clientApi<{ deleted: boolean }>(ApiEndpoints.Tenants.ById(id), {
      method: "DELETE",
    });
  },
};
