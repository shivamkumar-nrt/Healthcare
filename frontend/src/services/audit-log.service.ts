import { clientApi } from "@/lib/client-api";

export type AuditLogView = "activity" | "login-history" | "data-changes";

export interface AuditLogRow {
  id: string;
  timestamp: string;
  userId: string;
  userName: string;
  userRole: string;
  action: string;
  actionType: "create" | "read" | "update" | "delete" | "login" | "logout" | "export" | "settings" | "auth";
  module: string;
  resource: string;
  resourceId: string;
  ipAddress: string;
  userAgent: string;
  device: "Desktop" | "Mobile" | "Tablet";
  browser: string;
  location: string;
  status: "Success" | "Failed" | "Warning";
  severity: "Low" | "Medium" | "High" | "Critical";
  details: string;
  oldValue?: Record<string, unknown>;
  newValue?: Record<string, unknown>;
  sessionId: string;
  duration?: number;
}

export interface AuditLogResponse {
  rows: AuditLogRow[];
  stats: {
    total: number;
    today: number;
    critical: number;
    failed: number;
    uniqueUsers: number;
  };
  filterOptions: {
    modules: string[];
    users: Array<{ id: string; name: string }>;
  };
}

export interface AuditLogFilters {
  view?: AuditLogView;
  search?: string;
}

export function buildAuditLogQuery(filters: AuditLogFilters = {}) {
  const params = new URLSearchParams();
  if (filters.view) params.set("view", filters.view);
  if (filters.search) params.set("search", filters.search);
  const query = params.toString();
  return query ? `?${query}` : "";
}

export const auditLogService = {
  listLogs(filters: AuditLogFilters = {}) {
    return clientApi<AuditLogResponse>(`/audit/logs${buildAuditLogQuery(filters)}`, {
      method: "GET",
    });
  },

  getExportUrl(filters: AuditLogFilters = {}) {
    return `/api/v1/audit/logs/export${buildAuditLogQuery(filters)}`;
  },
};

