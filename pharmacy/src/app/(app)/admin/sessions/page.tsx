'use client';

import React, { Suspense, useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { ColumnDef } from '@tanstack/react-table';
import { Loader2, LogOut, MonitorSmartphone, XCircle } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { formatDateTime } from '@/lib/format';
import { useDebouncedLoadEffect, useLoadEffect } from '@/lib/useLoadEffect';
import { usePageState } from '@/lib/usePagination';
import { sortParam, toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { permissionHelp } from '@/lib/permissionHelp';
import { realmSlug } from '@/lib/staffRealm';
import { userDisplayName } from '@/lib/adminUserForm';
import {
  canRevokeOwnRow,
  hasOtherSessions,
  relativeAge,
  sessionGates,
  userIdFromQuery,
  type SessionRow,
} from '@/lib/sessions';
import { mySessionsApi, staffSessionsApi } from '@/lib/api/sessionsApi';
import { adminUsersApi, type AdminUserListItem } from '@/lib/api/adminApi';
import type { Paginated } from '@/lib/http';
import { DataTable, DataTableFilter, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { Notice, buttonClass } from '@/components/ui/form';
import { AdminHeader } from '@/components/admin/AdminParts';

/**
 * Administration → Sessions: where an account is signed in, and a way to end
 * those sign-ins.
 *
 * "My sessions" is every signed-in user's own list (`auth/sessions`). Ending
 * the session this page runs on is the app's normal sign-out, so the proxy
 * clears the cookie too; the API refuses to revoke it any other way.
 *
 * "Staff sessions" needs `tenant:staff:read` to look and `tenant:staff:update`
 * to sign someone out (`users/:id/sessions`, users.controller.ts). The backend
 * checks the person belongs to this clinic on every call; this screen only
 * decides what to offer.
 */
export default function SessionsPage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading sessions…</div>}>
      <SessionsScreen />
    </Suspense>
  );
}

/** USER_SESSIONS_PAGINATION_CONFIG.sortableColumns. */
type SessionSortColumn = 'createdAt' | 'lastSeenAt' | 'expiresAt' | 'updatedAt';

const SESSION_SORT_DIRECTIONS: SortDirections<SessionSortColumn> = {
  createdAt: 'DESC',
  lastSeenAt: 'DESC',
  expiresAt: 'DESC',
  updatedAt: 'DESC',
};

const DEFAULT_SESSION_SORT: TableSort<SessionSortColumn> = { column: 'updatedAt', direction: 'DESC' };

type FetchSessions = (page: number, limit: number, sortBy: string) => Promise<Paginated<SessionRow>>;

interface SessionList {
  rows: SessionRow[];
  total: number;
  page: number;
  pageSize: number;
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
  sort: TableSort<SessionSortColumn>;
  onSort: (column: string) => void;
  isLoading: boolean;
  loadError: string | null;
  /** When the rows were fetched - "last active" ages are measured from it. */
  loadedAt: number;
  reload: () => Promise<void>;
}

/** One paged session list, reloaded whenever its key, sort or page changes. */
function useSessionList(
  key: string | null,
  sortKey: string,
  fetchPage: FetchSessions | null,
): SessionList {
  const [rows, setRows] = useState<SessionRow[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(Boolean(fetchPage));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [sort, setSort] = usePersistentSort(sortKey, DEFAULT_SESSION_SORT, SESSION_SORT_DIRECTIONS);
  const { page, pageSize, setPage, setPageSize } = usePageState(key === null ? null : `${key}|${sortParam(sort)}`);
  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as SessionSortColumn, SESSION_SORT_DIRECTIONS));

  const reload = useCallback(async () => {
    if (!fetchPage) {
      setRows([]);
      setTotal(0);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setLoadError(null);
    try {
      const result = await fetchPage(page, pageSize, sortParam(sort));
      setRows(result.data);
      setTotal(result.meta.totalItems);
      setLoadedAt(Date.now());
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not load sessions.');
    } finally {
      setIsLoading(false);
    }
  }, [fetchPage, page, pageSize, sort]);

  useLoadEffect(reload, [reload]);

  return { rows, total, page, pageSize, setPage, setPageSize, sort, onSort, isLoading, loadError, loadedAt, reload };
}

function SessionsScreen() {
  const { currentUser, hasSlug, logout } = useRBAC();
  const toast = useToast();
  const searchParams = useSearchParams();
  const { canViewStaff, canRevokeStaff } = sessionGates(hasSlug);

  // ---- My sessions --------------------------------------------------------
  const fetchMine = useCallback(
    (page: number, limit: number, sortBy: string) => mySessionsApi.list({ page, limit, sortBy }),
    [],
  );
  const mine = useSessionList('mine', 'admin.sessions.mine', fetchMine);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isSigningOutOthers, setIsSigningOutOthers] = useState(false);

  const revokeMine = async (row: SessionRow) => {
    if (!window.confirm(`Sign out ${row.deviceLabel}? That device will have to sign in again.`)) return;
    setBusyId(row.id);
    const done = await toast.run(() => mySessionsApi.revoke(row.id), {
      success: `${row.deviceLabel} signed out.`,
      failure: 'Could not sign that session out.',
    });
    setBusyId(null);
    if (done !== null) await mine.reload();
  };

  const signOutOthers = async () => {
    if (!window.confirm('Sign out every other device? Only this one stays signed in.')) return;
    setIsSigningOutOthers(true);
    const done = await toast.run(() => mySessionsApi.revokeOthers(), {
      success: (result) =>
        result.revokedCount === 0
          ? 'No other device was signed in.'
          : `${result.revokedCount} other session${result.revokedCount === 1 ? '' : 's'} signed out.`,
      failure: 'Could not sign the other devices out.',
    });
    setIsSigningOutOthers(false);
    if (done !== null) await mine.reload();
  };

  const signOutHere = () => {
    if (!window.confirm('Sign out of this device?')) return;
    void logout();
  };

  // ---- Staff sessions -----------------------------------------------------
  const [staffSearch, setStaffSearch] = useState('');
  const [staff, setStaff] = useState<AdminUserListItem[]>([]);
  const [staffError, setStaffError] = useState<string | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<string>(
    () => userIdFromQuery(searchParams.get('user')) ?? '',
  );

  const loadStaff = useCallback(async () => {
    if (!canViewStaff) return;
    setStaffError(null);
    try {
      const result = await adminUsersApi.list({
        search: staffSearch,
        status: 'all',
        page: 1,
        limit: 100,
        sortBy: 'profile.firstName:ASC',
      });
      // Your own sessions are the list above.
      setStaff(result.data.filter((user) => user.id !== currentUser?.id));
    } catch (error) {
      setStaffError(error instanceof Error ? error.message : 'Could not load the staff list.');
    }
  }, [canViewStaff, staffSearch, currentUser?.id]);

  useDebouncedLoadEffect(loadStaff, [loadStaff], 300);

  const selectedUser = useMemo(
    () => staff.find((user) => user.id === selectedUserId) ?? null,
    [staff, selectedUserId],
  );
  const selectedName = selectedUser ? userDisplayName(selectedUser) : 'this person';

  const fetchStaff = useMemo<FetchSessions | null>(
    () =>
      canViewStaff && selectedUserId
        ? (page: number, limit: number, sortBy: string) =>
            staffSessionsApi.list(selectedUserId, { page, limit, sortBy })
        : null,
    [canViewStaff, selectedUserId],
  );
  const theirs = useSessionList(
    selectedUserId ? `staff:${selectedUserId}` : null,
    'admin.sessions.staff',
    fetchStaff,
  );

  const revokeTheirs = async (row: SessionRow) => {
    if (!selectedUserId) return;
    if (!window.confirm(`Sign ${selectedName} out of ${row.deviceLabel}?`)) return;
    setBusyId(row.id);
    const done = await toast.run(() => staffSessionsApi.revoke(selectedUserId, row.id), {
      success: `${selectedName} signed out of ${row.deviceLabel}.`,
      failure: 'Could not sign that session out.',
      forbidden: permissionHelp('sign staff out', currentUser?.role, [realmSlug('tenant:staff:update')]),
    });
    setBusyId(null);
    if (done !== null) await theirs.reload();
  };

  const staffOptions = useMemo(
    () => [
      { value: '', label: 'Choose a staff member…' },
      ...(selectedUserId && !selectedUser ? [{ value: selectedUserId, label: 'Selected staff member' }] : []),
      ...staff.map((user) => ({
        value: user.id,
        label: `${userDisplayName(user)}${user.role?.name ? ` · ${user.role.name}` : ''}${
          user.isActive ? '' : ' (inactive)'
        }`,
      })),
    ],
    [staff, selectedUserId, selectedUser],
  );

  const [isRevokingAll, setIsRevokingAll] = useState(false);
  const revokeAllTheirs = async () => {
    if (!selectedUserId) return;
    if (!window.confirm(`Sign ${selectedName} out of every device?`)) return;
    setIsRevokingAll(true);
    const done = await toast.run(() => staffSessionsApi.revokeAll(selectedUserId), {
      success: (result) =>
        `${selectedName} signed out of ${result.revokedCount} session${result.revokedCount === 1 ? '' : 's'}.`,
      failure: 'Could not sign them out.',
      forbidden: permissionHelp('sign staff out', currentUser?.role, [realmSlug('tenant:staff:update')]),
    });
    setIsRevokingAll(false);
    if (done !== null) await theirs.reload();
  };

  return (
    <div className="space-y-6">
      <AdminHeader
        icon={MonitorSmartphone}
        title="Sessions"
        description="Where your account is signed in, and a way to sign a lost or shared device out. One sign-in covers both the EMR and the pharmacy."
      />

      <section className="space-y-3" aria-labelledby="my-sessions-heading">
        <h2 id="my-sessions-heading" className="text-sm font-bold text-foreground">
          My sessions
        </h2>
        <DataTableToolbar
          onRefresh={() => void mine.reload()}
          isRefreshing={mine.isLoading}
          actions={
            <>
              <button
                type="button"
                onClick={() => void signOutOthers()}
                disabled={isSigningOutOthers || !hasOtherSessions(mine.rows, mine.total)}
                className={buttonClass.secondary}
                title="Every device except this one"
              >
                {isSigningOutOthers ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />}
                Sign out other devices
              </button>
              <button type="button" onClick={signOutHere} className={buttonClass.secondary}>
                <LogOut className="w-3.5 h-3.5" />
                Sign out this device
              </button>
            </>
          }
        />
        <SessionsTable
          list={mine}
          emptyText="No active session is recorded for your account yet. Sessions started before this feature was switched on are not listed; they end on their own within a day."
          busyId={busyId}
          canRevoke={canRevokeOwnRow}
          onRevoke={(row) => void revokeMine(row)}
        />
      </section>

      {canViewStaff && (
        <section className="space-y-3" aria-labelledby="staff-sessions-heading">
          <h2 id="staff-sessions-heading" className="text-sm font-bold text-foreground">
            Staff sessions
          </h2>
          {!canRevokeStaff && (
            <Notice tone="muted">
              Read-only: your role can see staff sessions but not end them. Signing someone out is
              the Staff → Update permission in Team → Roles.
            </Notice>
          )}
          <DataTableToolbar
            search={staffSearch}
            onSearchChange={setStaffSearch}
            searchPlaceholder="Find a staff member…"
            filters={
              <DataTableFilter
                label="Staff member"
                value={selectedUserId}
                onChange={setSelectedUserId}
                options={staffOptions}
                className="w-full sm:w-72"
              />
            }
            isFiltered={staffSearch !== ''}
            onReset={() => setStaffSearch('')}
            onRefresh={() => {
              void loadStaff();
              if (selectedUserId) void theirs.reload();
            }}
            isRefreshing={theirs.isLoading}
            actions={
              selectedUserId &&
              canRevokeStaff && (
                <button
                  type="button"
                  onClick={() => void revokeAllTheirs()}
                  disabled={isRevokingAll || theirs.total === 0}
                  className={buttonClass.secondary}
                >
                  {isRevokingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />}
                  Sign out everywhere
                </button>
              )
            }
          />
          {staffError && <Notice tone="danger">{staffError}</Notice>}
          {selectedUserId ? (
            <SessionsTable
              list={theirs}
              emptyText={`${selectedName} is not signed in anywhere.`}
              busyId={busyId}
              canRevoke={() => canRevokeStaff}
              onRevoke={(row) => void revokeTheirs(row)}
            />
          ) : (
            <p className="text-xs text-muted-foreground">
              Pick a staff member to see where they are signed in.
            </p>
          )}
        </section>
      )}
    </div>
  );
}

function SessionsTable({
  list,
  emptyText,
  busyId,
  canRevoke,
  onRevoke,
}: {
  list: SessionList;
  emptyText: string;
  busyId: string | null;
  canRevoke: (row: SessionRow) => boolean;
  onRevoke: (row: SessionRow) => void;
}) {
  const now = list.loadedAt;
  const columns = useMemo<ColumnDef<SessionRow>[]>(
    () => [
      {
        id: 'device',
        header: 'Device',
        meta: { className: 'font-medium text-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            {row.deviceLabel}
            {row.current && (
              <span className="ml-2 text-[11px] uppercase tracking-wide text-info">this device</span>
            )}
          </>
        ),
      },
      {
        id: 'ipAddress',
        header: 'IP address',
        meta: { className: 'text-muted-foreground tabular-nums' },
        cell: ({ row: { original: row } }) => row.ipAddress ?? '—',
      },
      {
        id: 'createdAt',
        header: 'Signed in',
        enableSorting: true,
        meta: { className: 'text-muted-foreground tabular-nums' },
        cell: ({ row: { original: row } }) => formatDateTime(row.createdAt),
      },
      {
        id: 'lastSeenAt',
        header: 'Last active',
        enableSorting: true,
        meta: { className: 'text-muted-foreground' },
        cell: ({ row: { original: row } }) => (
          <span title={row.lastSeenAt ? formatDateTime(row.lastSeenAt) : undefined}>
            {relativeAge(row.lastSeenAt, now) ?? '—'}
          </span>
        ),
      },
      {
        id: 'expiresAt',
        header: 'Expires',
        enableSorting: true,
        meta: { className: 'text-muted-foreground tabular-nums' },
        cell: ({ row: { original: row } }) => formatDateTime(row.expiresAt),
      },
      dateModifiedColumn<SessionRow>((row) => row.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) =>
          busyId === row.id ? (
            <Loader2 className="inline w-3.5 h-3.5 animate-spin text-muted-foreground" />
          ) : canRevoke(row) ? (
            <button
              type="button"
              onClick={() => onRevoke(row)}
              className="text-xs font-medium text-danger-emphasis hover:underline"
              aria-label={`Sign out ${row.deviceLabel}`}
            >
              Sign out
            </button>
          ) : null,
      },
    ],
    [busyId, canRevoke, onRevoke, now],
  );

  return (
    <div className="space-y-3">
      {list.loadError && <Notice tone="danger">{list.loadError}</Notice>}
      <DataTable
        columns={columns}
        data={list.rows}
        getRowId={(row) => row.id}
        loading={list.isLoading}
        noun="sessions"
        total={list.total}
        page={list.page}
        pageSize={list.pageSize}
        onPageChange={list.setPage}
        onPageSizeChange={list.setPageSize}
        sort={list.sort}
        onSort={list.onSort}
        emptyState={emptyText}
      />
    </div>
  );
}
