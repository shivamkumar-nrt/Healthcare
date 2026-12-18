import { clientApi } from "@/lib/client-api";

export type ReportsTrend = "up" | "down" | "neutral";

export type ReportsStatCard = {
  label: string;
  value: string;
  trend?: ReportsTrend;
  trendValue?: string;
  color?: string;
};

export type ReportsAnalyticsData = {
  stats: Record<string, ReportsStatCard[]>;
  monthlyRevenue: Array<{
    month: string;
    revenue: number;
    expenses: number;
    collections: number;
  }>;
  revenueByDept: Array<{
    name: string;
    value: number;
    amount: number;
    color: string;
  }>;
  dailyRevenue: Array<{ day: string; revenue: number; target: number }>;
  patientTrends: Array<{
    month: string;
    newPatients: number;
    returning: number;
    total: number;
  }>;
  patientDemographics: Array<{ name: string; male: number; female: number }>;
  topConditions: Array<{ condition: string; count: number; pct: number }>;
  appointmentData: Array<{
    day: string;
    booked: number;
    completed: number;
    noShow: number;
    cancelled: number;
  }>;
  appointmentsByType: Array<{ name: string; value: number; color: string }>;
  doctorPerformance: Array<{
    name: string;
    patients: number;
    avgTime: number;
    satisfaction: number;
    revenue: number;
  }>;
  labTestVolume: Array<{ month: string; tests: number; orders: number }>;
  labTAT: Array<{
    test: string;
    avgHours: number;
    target: number;
    volume: number;
  }>;
  labCategoryBreakdown: Array<{ name: string; value: number; color: string }>;
  sampleRejectionRate: Array<{
    month: string;
    total: number;
    rejected: number;
    rate: number;
  }>;
};

export type ReportType =
  | "overview"
  | "revenue"
  | "patients"
  | "appointments"
  | "lab"
  | "pharmacy"
  | "procedures"
  | "communications"
  | "audit";

export type ReportPeriod = "daily" | "weekly" | "monthly" | "custom";
export type ReportExportFormat = "csv" | "pdf";

export type AiReportBlock =
  | {
      type: "stat_cards";
      title: string;
      cards: Array<{
        label: string;
        value: string;
        trend?: ReportsTrend;
        trendValue?: string;
        color?: string;
      }>;
    }
  | {
      type: "table";
      title: string;
      columns: Array<{ key: string; label: string }>;
      rows: Array<Record<string, string | number | null>>;
    }
  | {
      type: "bar_chart" | "line_chart" | "area_chart" | "pie_chart";
      title: string;
      xKey: string;
      yKeys: string[];
      data: Array<Record<string, string | number | null>>;
    };

export type AiReportCitation = {
  label: string;
  source: string;
};

export type AiReportMessage = {
  id: string;
  threadId: string;
  role: "user" | "assistant";
  content: string;
  blocks: AiReportBlock[];
  citations: AiReportCitation[];
  followUpSuggestions: string[];
  metadata: Record<string, unknown>;
  status: "success" | "failed";
  createdAt: string;
};

export type AiReportThread = {
  id: string;
  title: string;
  filters: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  messages?: AiReportMessage[];
};

export type ReportCatalogOption = {
  id: string;
  label: string;
};

export type ReportCatalogData = {
  reports: Array<{
    id: ReportType;
    label: string;
    description: string;
    permission: string;
  }>;
  periods: ReportPeriod[];
  exportFormats: ReportExportFormat[];
  filterOptions: {
    branches: ReportCatalogOption[];
    departments: ReportCatalogOption[];
    doctors: ReportCatalogOption[];
    patients: ReportCatalogOption[];
  };
};

export type ReportDetailsData = {
  report: ReportType;
  columns: Array<{ key: string; label: string }>;
  data: Array<Record<string, string | number | null>>;
  meta: {
    totalItems: number;
    itemCount: number;
    itemsPerPage: number;
    totalPages: number;
    currentPage: number;
    sortBy: string;
    sortOrder: "ASC" | "DESC";
  };
};

export type ReportsAnalyticsFilters = {
  report?: string;
  tab?: string;
  period?: ReportPeriod;
  dateFrom?: string;
  dateTo?: string;
  branchId?: string;
  departmentId?: string;
  doctorId?: string;
  patientId?: string;
  status?: string;
  paymentMethod?: string;
  search?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: "ASC" | "DESC";
  format?: ReportExportFormat;
};

export function buildReportsAnalyticsQuery(
  filters: ReportsAnalyticsFilters = {},
) {
  const params = new URLSearchParams();
  if (filters.report) params.set("report", filters.report);
  if (filters.tab) params.set("tab", filters.tab);
  if (filters.period) params.set("period", filters.period);
  if (filters.dateFrom) params.set("dateFrom", filters.dateFrom);
  if (filters.dateTo) params.set("dateTo", filters.dateTo);
  if (filters.branchId) params.set("branchId", filters.branchId);
  if (filters.departmentId) params.set("departmentId", filters.departmentId);
  if (filters.doctorId) params.set("doctorId", filters.doctorId);
  if (filters.patientId) params.set("patientId", filters.patientId);
  if (filters.status) params.set("status", filters.status);
  if (filters.paymentMethod) params.set("paymentMethod", filters.paymentMethod);
  if (filters.search) params.set("search", filters.search);
  if (filters.page) params.set("page", String(filters.page));
  if (filters.limit) params.set("limit", String(filters.limit));
  if (filters.sortBy) params.set("sortBy", filters.sortBy);
  if (filters.sortOrder) params.set("sortOrder", filters.sortOrder);
  if (filters.format) params.set("format", filters.format);
  const query = params.toString();
  return query ? `?${query}` : "";
}

const REPORTS_CLIENT_CACHE_TTL_MS = 5 * 60 * 1000;

type ClientCacheEntry<T> = {
  expiresAt: number;
  value: T;
};

let catalogCache: ClientCacheEntry<ReportCatalogData> | null = null;
let catalogInflight: Promise<ReportCatalogData> | null = null;

const analyticsCache = new Map<
  string,
  ClientCacheEntry<ReportsAnalyticsData>
>();
const analyticsInflight = new Map<string, Promise<ReportsAnalyticsData>>();
const detailsInflight = new Map<string, Promise<ReportDetailsData>>();

function readCache<T>(entry: ClientCacheEntry<T> | undefined | null) {
  if (!entry || entry.expiresAt <= Date.now()) {
    return null;
  }

  return entry.value;
}

function writeCache<T>(value: T): ClientCacheEntry<T> {
  return {
    value,
    expiresAt: Date.now() + REPORTS_CLIENT_CACHE_TTL_MS,
  };
}

export const reportsService = {
  getCatalog() {
    const cached = readCache(catalogCache);
    if (cached) {
      return Promise.resolve(cached);
    }

    if (catalogInflight) {
      return catalogInflight;
    }

    catalogInflight = clientApi<ReportCatalogData>("/reports/catalog", {
      method: "GET",
    })
      .then((data) => {
        catalogCache = writeCache(data);
        return data;
      })
      .finally(() => {
        catalogInflight = null;
      });

    return catalogInflight;
  },

  getCachedAnalytics(filters: ReportsAnalyticsFilters = {}) {
    return readCache(analyticsCache.get(buildReportsAnalyticsQuery(filters)));
  },

  getAnalytics(
    filters: ReportsAnalyticsFilters = {},
    options: { forceRefresh?: boolean } = {},
  ) {
    const cacheKey = buildReportsAnalyticsQuery(filters);
    if (!options.forceRefresh) {
      const cached = readCache(analyticsCache.get(cacheKey));
      if (cached) {
        return Promise.resolve(cached);
      }

      const inflight = analyticsInflight.get(cacheKey);
      if (inflight) {
        return inflight;
      }
    }

    const request = clientApi<ReportsAnalyticsData>(
      `/reports/analytics${buildReportsAnalyticsQuery(filters)}`,
      { method: "GET" },
    )
      .then((data) => {
        analyticsCache.set(cacheKey, writeCache(data));
        return data;
      })
      .finally(() => {
        analyticsInflight.delete(cacheKey);
      });

    analyticsInflight.set(cacheKey, request);
    return request;
  },

  getDetails(filters: ReportsAnalyticsFilters = {}) {
    const cacheKey = buildReportsAnalyticsQuery(filters);
    const inflight = detailsInflight.get(cacheKey);
    if (inflight) {
      return inflight;
    }

    const request = clientApi<ReportDetailsData>(
      `/reports/details${buildReportsAnalyticsQuery(filters)}`,
      { method: "GET" },
    ).finally(() => {
      detailsInflight.delete(cacheKey);
    });

    detailsInflight.set(cacheKey, request);
    return request;
  },

  getExportUrl(
    filters: ReportsAnalyticsFilters = {},
    format: ReportExportFormat = "csv",
  ) {
    return `/api/v1/reports/export${buildReportsAnalyticsQuery({
      ...filters,
      format,
    })}`;
  },

  listAiThreads() {
    return clientApi<AiReportThread[]>("/reports/ai/threads", {
      method: "GET",
    });
  },

  createAiThread(input: { title?: string; filters?: ReportsAnalyticsFilters }) {
    return clientApi<AiReportThread>("/reports/ai/threads", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  getAiThread(id: string) {
    return clientApi<AiReportThread>(`/reports/ai/threads/${id}`, {
      method: "GET",
    });
  },

  sendAiMessage(
    id: string,
    input: { question: string; filters?: ReportsAnalyticsFilters },
  ) {
    return clientApi<AiReportMessage>(`/reports/ai/threads/${id}/messages`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  deleteAiThread(id: string) {
    return clientApi<{ id: string; deleted: boolean }>(
      `/reports/ai/threads/${id}`,
      { method: "DELETE" },
    );
  },
};
