import { clientApi } from "@/lib/client-api";

export interface AiUsageTotals {
  aiCreditsIncluded: number;
  creditUnitsUsed: number;
  remainingCredits: number;
  totalCharge: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  requestCount: number;
}

export interface AiUsageBreakdown {
  key: string;
  requestCount: number;
  totalTokens: number;
  totalCharge: number;
  creditUnits: number;
}

export interface AiUsageSummary {
  totals: AiUsageTotals;
  byDate: AiUsageBreakdown[];
  byProvider: AiUsageBreakdown[];
  byModel: AiUsageBreakdown[];
  byPurpose: AiUsageBreakdown[];
  /**
   * Spend per `feature:purpose` pair — what the AI Reporting switchboard folds
   * into one row per switch. Absent on responses from a backend that predates
   * it, so callers must default it.
   */
  byFeature?: AiUsageBreakdown[];
}

export interface AiUsageEvent {
  id: string;
  tenantId: string;
  tenantName: string | null;
  userId: string | null;
  requestId: string | null;
  feature: string;
  purpose: string;
  provider: string;
  model: string;
  operation: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  totalCharge: number;
  creditUnits: number;
  currency: string;
  durationMs: number;
  status: string;
  errorCode: string | null;
  errorCategory: string | null;
  appointmentId: string | null;
  patientId: string | null;
  fileMimeType: string | null;
  fileSizeBytes: number | null;
  createdAt: string;
}

export interface AiUsageEventsResponse {
  items: AiUsageEvent[];
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

export interface AiModelPricing {
  id: string;
  provider: string;
  model: string;
  purpose: string;
  currency: string;
  inputTokenRatePerMillion: number;
  outputTokenRatePerMillion: number;
  fixedRequestCharge: number;
  isActive: boolean;
}

export interface AiUsageFilters {
  period?: "daily" | "weekly" | "monthly";
  from?: string;
  to?: string;
  tenantId?: string;
  provider?: string;
  model?: string;
  purpose?: string;
  page?: number;
  limit?: number;
}

function buildQuery(filters: AiUsageFilters = {}) {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      params.set(key, String(value));
    }
  });
  const query = params.toString();
  return query ? `?${query}` : "";
}

export const aiUsageService = {
  getTenantSummary: (filters?: AiUsageFilters) =>
    clientApi<AiUsageSummary>(`/ai-usage/summary${buildQuery(filters)}`),

  getTenantEvents: (filters?: AiUsageFilters) =>
    clientApi<AiUsageEventsResponse>(`/ai-usage/events${buildQuery(filters)}`),

  getAdminSummary: (filters?: AiUsageFilters) =>
    clientApi<AiUsageSummary>(`/admin/ai-usage/summary${buildQuery(filters)}`),

  getAdminEvents: (filters?: AiUsageFilters) =>
    clientApi<AiUsageEventsResponse>(
      `/admin/ai-usage/events${buildQuery(filters)}`,
    ),

  listPricing: () =>
    clientApi<AiModelPricing[]>("/admin/ai-usage/pricing"),

  updatePricing: (
    id: string,
    payload: Partial<
      Pick<
        AiModelPricing,
        | "currency"
        | "inputTokenRatePerMillion"
        | "outputTokenRatePerMillion"
        | "fixedRequestCharge"
        | "isActive"
      >
    >,
  ) =>
    clientApi<AiModelPricing>(`/admin/ai-usage/pricing/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
};
