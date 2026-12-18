import { ApiEndpoints } from "@/config/api";
import { clientApi } from "@/lib/client-api";

export interface SubscriptionAddOnCatalogEntity {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  icon: string;
  pricePerMonth: number;
  billingCycle: string;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionTenantAddOnEntity extends SubscriptionAddOnCatalogEntity {
  enabled: boolean;
  usageLabel: string | null;
  usagePercent: number;
}

export interface SubscriptionAddOnCatalogPayload {
  slug?: string;
  name: string;
  description: string;
  category: string;
  icon: string;
  pricePerMonth: number;
  billingCycle: string;
  isActive: boolean;
  sortOrder: number;
}

export interface SubscriptionAddOnFilters {
  search?: string;
  status?: string;
}

export interface ToggleSubscriptionAddOnPayload {
  enabled: boolean;
  usageLabel?: string | null;
  usagePercent?: number;
}

export const subscriptionAddOnsService = {
  getCatalog: (filters: SubscriptionAddOnFilters = {}) => {
    const params = new URLSearchParams();
    if (filters.search?.trim()) params.set("search", filters.search.trim());
    if (filters.status && filters.status !== "all") {
      params.set("status", filters.status);
    }
    const query = params.toString();
    return clientApi<SubscriptionAddOnCatalogEntity[]>(
      `${ApiEndpoints.Subscriptions.AddOnCatalog}${query ? `?${query}` : ""}`,
      { cache: "no-store" },
    );
  },

  getCatalogItem: (id: string) =>
    clientApi<SubscriptionAddOnCatalogEntity>(
      ApiEndpoints.Subscriptions.AddOnCatalogById(id),
      { cache: "no-store" },
    ),

  createCatalogItem: (payload: SubscriptionAddOnCatalogPayload) =>
    clientApi<SubscriptionAddOnCatalogEntity>(
      ApiEndpoints.Subscriptions.AddOnCatalog,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  updateCatalogItem: (
    id: string,
    payload: Omit<SubscriptionAddOnCatalogPayload, "slug">,
  ) =>
    clientApi<SubscriptionAddOnCatalogEntity>(
      ApiEndpoints.Subscriptions.AddOnCatalogById(id),
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    ),

  deactivateCatalogItem: (id: string) =>
    clientApi<SubscriptionAddOnCatalogEntity>(
      ApiEndpoints.Subscriptions.AddOnCatalogById(id),
      { method: "DELETE" },
    ),

  getSubscriptionAddOns: (subscriptionId: string) =>
    clientApi<SubscriptionTenantAddOnEntity[]>(
      ApiEndpoints.Subscriptions.SubscriptionAddOns(subscriptionId),
      { cache: "no-store" },
    ),

  toggleSubscriptionAddOn: (
    subscriptionId: string,
    slug: string,
    payload: ToggleSubscriptionAddOnPayload,
  ) =>
    clientApi<SubscriptionTenantAddOnEntity[]>(
      ApiEndpoints.Subscriptions.SubscriptionAddOnBySlug(subscriptionId, slug),
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    ),
};
