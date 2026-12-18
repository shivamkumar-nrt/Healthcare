'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Download, History, Loader2 } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { count, daysAgoIso, formatDateTime, todayIso } from '@/lib/format';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { permissionHelp } from '@/lib/permissionHelp';
import { ADMIN_ENDPOINT_SLUGS, canUseEndpoint } from '@/lib/adminPermissions';
import {
  LOGIN_EVENT_TYPES,
  filterLoginHistory,
  loginEventLabel,
  loginHistoryUsers,
  type LoginEventType,
  type LoginHistoryFilters,
  type LoginHistoryRow,
} from '@/lib/adminLoginHistory';
import { adminAuditApi } from '@/lib/api/adminApi';
import { PermissionNote } from '@/components/PermissionNote';
import { DataTable, DataTableFilter, DataTableToolbar } from '@/components/ui/DataTable';
import { Notice, buttonClass, inputClass } from '@/components/ui/form';
import { AdminHeader, NotInRole } from '@/components/admin/AdminParts';

const STATUS_TONE: Record<string, string> = {
  Success: 'text-success font-bold',
  Failed: 'text-danger-emphasis font-bold',
  Warning: 'text-warning-emphasis font-bold',
};

const EVENT_OPTIONS = [
  { value: '', label: 'Any event' },
  ...LOGIN_EVENT_TYPES.map((type) => ({ value: type.value, label: type.label })),
];

const RESULT_OPTIONS = [
  { value: '', label: 'Any result' },
  { value: 'Success', label: 'Success' },
  { value: 'Failed', label: 'Failed' },
  { value: 'Warning', label: 'Warning' },
];

const defaultFilters = (): LoginHistoryFilters => ({
  from: daysAgoIso(30),
  to: todayIso(),
  userId: '',
  eventType: '',
  status: '',
});

const COLUMNS: ColumnDef<LoginHistoryRow>[] = [
  {
    id: 'timestamp',
    header: 'When',
    meta: { className: 'text-muted-foreground tabular-nums' },
    cell: ({ row: { original: row } }) => formatDateTime(row.timestamp),
  },
  {
    id: 'user',
    header: 'User',
    cell: ({ row: { original: row } }) => (
      <>
        <span className="block font-medium text-foreground">{row.userName}</span>
        <span className="block text-[11px] text-muted-foreground">{row.userRole}</span>
      </>
    ),
  },
  {
    id: 'event',
    header: 'Event',
    meta: { className: 'text-foreground' },
    cell: ({ row: { original: row } }) => (
      <>
        {loginEventLabel(row.actionType)}
        <span className="block text-[11px] text-muted-foreground">{row.action}</span>
      </>
    ),
  },
  {
    id: 'status',
    header: 'Result',
    cell: ({ row: { original: row } }) => (
      <span className={`text-xs ${STATUS_TONE[row.status] ?? 'text-muted-foreground'}`}>{row.status}</span>
    ),
  },
  {
    id: 'ipAddress',
    header: 'IP address',
    meta: { className: 'text-muted-foreground tabular-nums' },
    cell: ({ row: { original: row } }) => row.ipAddress,
  },
  {
    id: 'device',
    header: 'Device',
    meta: { className: 'text-muted-foreground' },
    cell: ({ row: { original: row } }) => (
      <span title={row.userAgent}>
        {row.browser} · {row.device}
      </span>
    ),
  },
];

/**
 * Administration → Login History: who signed in, out, or changed a password,
 * and from where.
 *
 * `GET audit/logs?view=login-history` - the EMR audit page's own call. For
 * this view the API needs `tenant:staff:read` or
 * `tenant:analytics.reports:operations` (audit-log.service.ts); a dashboard
 * permission alone is refused. No pharmacy permission key maps to either, so
 * the screen opens on CAN_MANAGE_RBAC like the rest of Administration, then
 * checks those two slugs before asking.
 *
 * The endpoint takes only `view` and `search`, so the date range, user, event
 * and status filters and the paging are applied here to what it returns. The
 * export is the server's CSV, which applies only the search.
 */
export default function LoginHistoryPage() {
  const { currentUser, hasAccess, permissionSlugs } = useRBAC();
  const toast = useToast();
  const canOpen = hasAccess('CAN_MANAGE_RBAC');
  const canRead = canUseEndpoint(permissionSlugs, 'loginHistoryRead');

  const [rows, setRows] = useState<LoginHistoryRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<LoginHistoryFilters>(defaultFilters);

  const load = useCallback(async () => {
    if (!canOpen || !canRead) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setLoadError(null);
    try {
      const data = await adminAuditApi.loginHistory(search);
      setRows(data?.rows ?? []);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not load the login history.');
    } finally {
      setIsLoading(false);
    }
  }, [canOpen, canRead, search]);

  useDebouncedLoadEffect(load, [load], 300);

  const users = useMemo(() => loginHistoryUsers(rows), [rows]);
  const shown = useMemo(() => filterLoginHistory(rows, filters), [rows, filters]);
  const paged = usePagedRows(
    shown,
    `${search.trim()}|${filters.from}|${filters.to}|${filters.userId}|${filters.eventType}|${filters.status}`,
  );
  const failedCount = useMemo(() => shown.filter((row) => row.status === 'Failed').length, [shown]);

  const setFilter = <K extends keyof LoginHistoryFilters>(key: K, value: LoginHistoryFilters[K]) =>
    setFilters((current) => ({ ...current, [key]: value }));

  const userOptions = useMemo(
    () => [{ value: '', label: 'Everyone' }, ...users.map((user) => ({ value: user.id, label: user.name }))],
    [users],
  );

  const isFiltered = (() => {
    const initial = defaultFilters();
    return (
      search.trim() !== '' ||
      (Object.keys(initial) as (keyof LoginHistoryFilters)[]).some((key) => filters[key] !== initial[key])
    );
  })();
  const resetFilters = () => {
    setSearch('');
    setFilters(defaultFilters());
  };

  const exportCsv = async () => {
    setIsExporting(true);
    await toast.run(() => adminAuditApi.exportLoginHistory(search), {
      success: 'Login history exported.',
      failure: 'Could not export the login history.',
      forbidden: permissionHelp('export the login history', currentUser?.role, [
        ...ADMIN_ENDPOINT_SLUGS.loginHistoryRead,
      ]),
    });
    setIsExporting(false);
  };

  if (!canOpen) {
    return (
      <NotInRole title="Login history is not part of your role">
        {permissionHelp('see the login history', currentUser?.role, ['tenant:role:read', 'tenant:staff:read'])}
      </NotInRole>
    );
  }

  if (!canRead) {
    return (
      <PermissionNote>
        Your role cannot read the clinic&apos;s audit log, which the login history comes from. It
        needs tenant:staff:read or tenant:analytics.reports:operations - an admin can grant
        either in Team → Roles.
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-4">
      <AdminHeader
        icon={History}
        title="Login History"
        description="Sign-ins, sign-outs and password / OTP events for the whole clinic - the EMR's audit log, login view."
        actions={
          <button
            type="button"
            onClick={() => void exportCsv()}
            disabled={isExporting}
            className={buttonClass.secondary}
            title="The server's CSV: applies the search, not the date, user or event filters"
          >
            {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            Export CSV
          </button>
        }
      />

      <Notice tone="muted">
        The audit log returns its 200 most recent events of any kind, and this view keeps the
        sign-in ones among them - on a busy day older sign-ins fall outside it. The export follows
        the search box only.
      </Notice>

      {loadError && <Notice tone="danger">{loadError}</Notice>}

      <div className="space-y-3">
        <DataTableToolbar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Name, action or IP address…"
          filters={
            <>
              <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
                <input
                  type="date"
                  value={filters.from}
                  max={filters.to || undefined}
                  onChange={(event) => setFilter('from', event.target.value)}
                  aria-label="From date"
                  className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
                />
                to
                <input
                  type="date"
                  value={filters.to}
                  min={filters.from || undefined}
                  onChange={(event) => setFilter('to', event.target.value)}
                  aria-label="To date"
                  className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
                />
              </div>
              <DataTableFilter
                label="Filter by user"
                value={filters.userId}
                onChange={(value) => setFilter('userId', value)}
                options={userOptions}
                className="w-full sm:w-44"
              />
              <DataTableFilter
                label="Filter by event"
                value={filters.eventType}
                onChange={(value) => setFilter('eventType', value as LoginEventType | '')}
                options={EVENT_OPTIONS}
              />
              <DataTableFilter
                label="Filter by result"
                value={filters.status}
                onChange={(value) => setFilter('status', value as LoginHistoryFilters['status'])}
                options={RESULT_OPTIONS}
                className="w-full sm:w-36"
              />
            </>
          }
          isFiltered={isFiltered}
          onReset={resetFilters}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
        />

        <DataTable
          columns={COLUMNS}
          data={paged.pageRows}
          getRowId={(row) => row.id}
          loading={isLoading}
          noun="events"
          stickyLastColumn={false}
          total={paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          emptyState={rows.length === 0 ? 'No sign-in events recorded.' : 'Nothing matches these filters.'}
          footerContent={
            failedCount > 0 ? (
              <p className="text-xs text-danger-emphasis tabular-nums">
                {count(failedCount)} failed of {count(shown.length)} event{shown.length === 1 ? '' : 's'}
              </p>
            ) : undefined
          }
        />
      </div>
    </div>
  );
}
