import type { AuditLogResponse } from "@/services/audit-log.service";
import { hasPermissionSlug } from "@/lib/tenant-permissions";

/**
 * Mirrors the API: the login-history view needs one of these on top of the
 * route's own gate, so a dashboard-only reader is not shown other people's
 * sign-ins (or a request the API will refuse).
 */
export const LOGIN_HISTORY_PERMISSIONS = [
  "tenant:staff:read",
  "tenant:analytics.reports:operations",
] as const;

export function canViewLoginHistory(permissionSlugs: Set<string>): boolean {
  return LOGIN_HISTORY_PERMISSIONS.some((permission) =>
    hasPermissionSlug(permissionSlugs, permission),
  );
}

export const EMPTY_AUDIT_LOG_RESPONSE: AuditLogResponse = {
  rows: [],
  stats: {
    total: 0,
    today: 0,
    critical: 0,
    failed: 0,
    uniqueUsers: 0,
  },
  filterOptions: {
    modules: [],
    users: [],
  },
};

export function normalizeAuditLogResponse(
  input?: Partial<AuditLogResponse> | null,
): AuditLogResponse {
  return {
    rows: Array.isArray(input?.rows) ? input.rows : [],
    stats: {
      total: Number(input?.stats?.total ?? 0),
      today: Number(input?.stats?.today ?? 0),
      critical: Number(input?.stats?.critical ?? 0),
      failed: Number(input?.stats?.failed ?? 0),
      uniqueUsers: Number(input?.stats?.uniqueUsers ?? 0),
    },
    filterOptions: {
      modules: Array.isArray(input?.filterOptions?.modules)
        ? input.filterOptions.modules
        : [],
      users: Array.isArray(input?.filterOptions?.users)
        ? input.filterOptions.users
        : [],
    },
  };
}

