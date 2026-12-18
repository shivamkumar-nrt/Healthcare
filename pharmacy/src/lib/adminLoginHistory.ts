/**
 * Filtering for Administration → Login History.
 *
 * `GET audit/logs?view=login-history` takes only `view` and `search`
 * (AuditLogQueryDto); it has no date, user, event or page parameters, and it
 * answers with every matching row at once. So the date range, the user, the
 * event type and the paging are applied here, to the rows it returned.
 */

export type LoginEventType = 'login' | 'logout' | 'auth';

/** The row shape `TenantAuditLogService.listLogs` returns. */
export interface LoginHistoryRow {
  id: string;
  timestamp: string;
  userId: string;
  userName: string;
  userRole: string;
  action: string;
  actionType: string;
  ipAddress: string;
  userAgent: string;
  device: string;
  browser: string;
  status: 'Success' | 'Failed' | 'Warning' | string;
  details: string;
}

/** The three action types the server's login-history view keeps. */
export const LOGIN_EVENT_TYPES: ReadonlyArray<{ value: LoginEventType; label: string }> = [
  { value: 'login', label: 'Sign-in' },
  { value: 'logout', label: 'Sign-out' },
  { value: 'auth', label: 'Password / OTP' },
];

export interface LoginHistoryFilters {
  /** `YYYY-MM-DD`, inclusive, in local time. Empty for no bound. */
  from: string;
  to: string;
  userId: string;
  eventType: LoginEventType | '';
  status: 'Success' | 'Failed' | 'Warning' | '';
}

function localDay(timestamp: string): string | null {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return null;
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The rows that match every set filter. Dates compare as the local calendar
 * day of the event, so "to 24 Sep" includes 11:59 pm on the 24th.
 */
export function filterLoginHistory(
  rows: readonly LoginHistoryRow[],
  filters: LoginHistoryFilters,
): LoginHistoryRow[] {
  return rows.filter((row) => {
    if (filters.from || filters.to) {
      const day = localDay(row.timestamp);
      if (!day) return false;
      if (filters.from && day < filters.from) return false;
      if (filters.to && day > filters.to) return false;
    }
    if (filters.userId && row.userId !== filters.userId) return false;
    if (filters.eventType && row.actionType !== filters.eventType) return false;
    if (filters.status && row.status !== filters.status) return false;
    return true;
  });
}

/** The people in the rows, for the user filter, by name. */
export function loginHistoryUsers(
  rows: readonly LoginHistoryRow[],
): Array<{ id: string; name: string }> {
  const byId = new Map<string, string>();
  for (const row of rows) {
    if (!byId.has(row.userId)) byId.set(row.userId, row.userName);
  }
  return [...byId.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function loginEventLabel(actionType: string): string {
  return LOGIN_EVENT_TYPES.find((entry) => entry.value === actionType)?.label ?? actionType;
}
