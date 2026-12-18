import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type { PaginatedData } from "@/types/api";

export interface SubscriptionEntity {
  id: string;
  subscriptionId: string;
  tenantId: string;
  tenantName: string;
  planId: string;
  planName: string;
  planColor: string;
  startDate: string;
  endDate: string;
  status: string;
  amount: number;
  currency: string;
  durationMonths: number;
  billingCycle: string;
  paymentStatus: string;
  autoRenew: boolean;
  createdDate: string;
  nextBillingDate: string;
}

export interface SubscriptionDetailEntity extends SubscriptionEntity {
  billingSummary: {
    totalPaid: number;
    invoiceCount: number;
  };
}

export interface SubscriptionInvoiceEntity {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  description: string;
  amount: number;
  currency: string;
  status: "paid" | "pending" | "failed" | string;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
}

export interface SubscriptionFilters {
  search?: string;
  status?: string;
  planName?: string;
  planId?: string;
  paymentStatus?: string;
  tenantId?: string;
}

export interface SubscriptionPagination {
  page?: number;
  pageSize?: number;
}

export interface SubscriptionSort {
  field:
    | "subscriptionId"
    | "tenant.name"
    | "plan.name"
    | "totalAmount"
    | "billingCycle"
    | "status"
    | "paymentStatus"
    | "nextBillingDate"
    | "createdAt";
  direction: "ASC" | "DESC";
}

export const subscriptionsService = {
  getSubscriptions: async (
    filters: SubscriptionFilters = {},
    pagination: SubscriptionPagination = {},
    sort?: SubscriptionSort,
  ): Promise<PaginatedData<SubscriptionEntity>> => {
    const params = new URLSearchParams();

    if (filters.search?.trim()) {
      params.set("search", filters.search.trim());
    }

    if (filters.status && filters.status !== "all") {
      params.set("filter.status", `$eq:${filters.status}`);
    }

    if (filters.paymentStatus && filters.paymentStatus !== "all") {
      params.set("filter.paymentStatus", `$eq:${filters.paymentStatus}`);
    }

    if (filters.planName && filters.planName !== "all") {
      params.set("filter.plan.name", `$eq:${filters.planName}`);
    }

    if (filters.planId) {
      params.set("filter.planId", `$eq:${filters.planId}`);
    }

    if (filters.tenantId) {
      params.set("filter.tenantId", `$eq:${filters.tenantId}`);
    }

    params.set("page", String(pagination.page ?? 1));
    params.set("limit", String(pagination.pageSize ?? 10));
    params.append(
      "sortBy",
      `${sort?.field ?? "createdAt"}:${sort?.direction ?? "DESC"}`,
    );

    return clientPaginatedApi<SubscriptionEntity>(
      `${ApiEndpoints.Subscriptions.List}?${params.toString()}`,
    );
  },

  getSubscriptionById: async (id: string): Promise<SubscriptionDetailEntity> =>
    clientApi<SubscriptionDetailEntity>(ApiEndpoints.Subscriptions.ById(id)),

  cancelSubscription: async (id: string) =>
    clientApi<{ id: string; status: string; autoRenew: boolean }>(
      ApiEndpoints.Subscriptions.Cancel(id),
      {
        method: "PATCH",
      },
    ),

  getInvoices: async (id: string): Promise<SubscriptionInvoiceEntity[]> =>
    clientApi<SubscriptionInvoiceEntity[]>(ApiEndpoints.Subscriptions.Invoices(id)),

  getInvoicePdfUrl: (id: string, invoiceId: string) =>
    `/api/v1${ApiEndpoints.Subscriptions.InvoicePdf(id, invoiceId)}`,
};
