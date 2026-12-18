'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Loader2,
  MonitorSmartphone,
  Pencil,
  Plus,
  Power,
  Trash2,
  Users as UsersIcon,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { formatDateTime } from '@/lib/format';
import { useDebouncedLoadEffect, useLoadEffect } from '@/lib/useLoadEffect';
import { usePageState } from '@/lib/usePagination';
import { pageCount } from '@/lib/pagination';
import { sortParam, toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { permissionHelp } from '@/lib/permissionHelp';
import { realmSlug } from '@/lib/staffRealm';
import { canUseEndpoint } from '@/lib/adminPermissions';
import { userDisplayName } from '@/lib/adminUserForm';
import {
  adminUsersApi,
  type AdminUserListItem,
  type AssignableBranch,
  type AssignableDepartment,
  type AssignableRole,
  type UserStatusFilter,
} from '@/lib/api/adminApi';
import { PermissionNote } from '@/components/PermissionNote';
import {
  DataTable,
  DataTableFilter,
  DataTableToolbar,
  dateModifiedColumn,
} from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import { Notice, buttonClass } from '@/components/ui/form';
import { AdminHeader, NotInRole, StatusPill } from '@/components/admin/AdminParts';
import { UserFormModal } from '@/components/admin/UserFormModal';

/** USERS_PAGINATION_CONFIG.sortableColumns the table offers. */
type UserSortColumn =
  | 'profile.firstName'
  | 'email'
  | 'role.name'
  | 'isActive'
  | 'createdAt'
  | 'updatedAt';

const SORT_DIRECTIONS: SortDirections<UserSortColumn> = {
  'profile.firstName': 'ASC',
  email: 'ASC',
  'role.name': 'ASC',
  isActive: 'DESC',
  createdAt: 'DESC',
  updatedAt: 'DESC',
};

const DEFAULT_SORT: TableSort<UserSortColumn> = { column: 'updatedAt', direction: 'DESC' };

const STATUS_OPTIONS = [
  { value: 'all', label: 'Any status' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];

/**
 * Administration → Users: the clinic's staff accounts.
 *
 * The same `/users` API the EMR's Team → Staff page uses, so there is one
 * list of people and either app can manage it. Reading needs staff read;
 * each action is shown only to a role the API would let take it
 * (users.controller.ts: create → staff:create, edit and activate/deactivate
 * → staff:update, delete → staff:delete).
 *
 * Lists are scoped by the active clinic branch the way the EMR's are - the
 * `x-active-branch-id` header narrows what `/users` returns.
 */
export default function AdminUsersPage() {
  const { currentUser, hasAccess, permissionSlugs, reloadDirectory } = useRBAC();
  const toast = useToast();
  const canOpen = hasAccess('CAN_MANAGE_RBAC');
  const canRead = canUseEndpoint(permissionSlugs, 'staffRead');
  const canCreate = canUseEndpoint(permissionSlugs, 'staffCreate');
  const canUpdate = canUseEndpoint(permissionSlugs, 'staffUpdate');
  const canDelete = canUseEndpoint(permissionSlugs, 'staffDelete');

  const [rows, setRows] = useState<AdminUserListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [status, setStatus] = useState<UserStatusFilter>('all');
  const [sort, setSort] = usePersistentSort('admin.users', DEFAULT_SORT, SORT_DIRECTIONS);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);

  const [roles, setRoles] = useState<AssignableRole[]>([]);
  const [departments, setDepartments] = useState<AssignableDepartment[]>([]);
  const [branches, setBranches] = useState<AssignableBranch[]>([]);

  const { page, pageSize, setPage, setPageSize } = usePageState(
    `${search.trim()}|${roleFilter}|${status}|${sortParam(sort)}`,
  );

  const load = useCallback(async () => {
    if (!canOpen || !canRead) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setLoadError(null);
    try {
      const result = await adminUsersApi.list({
        search,
        roleId: roleFilter,
        status,
        page,
        limit: pageSize,
        sortBy: sortParam(sort),
      });
      // A delete emptied the last page: step back to the page that has rows.
      const lastPage = pageCount(result.meta.totalItems, pageSize);
      if (result.data.length === 0 && page > lastPage) {
        setPage(lastPage);
        return;
      }
      setRows(result.data);
      setTotal(result.meta.totalItems);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not load users.');
    } finally {
      setIsLoading(false);
    }
  }, [canOpen, canRead, search, roleFilter, status, page, pageSize, sort, setPage]);

  useDebouncedLoadEffect(load, [load], 300);

  // The pickers: the same meta endpoints the EMR staff form reads.
  const loadMeta = useCallback(async () => {
    if (!canOpen || !canRead) return;
    const [roleRows, departmentRows, branchRows] = await Promise.all([
      adminUsersApi.assignableRoles().catch(() => [] as AssignableRole[]),
      adminUsersApi.assignableDepartments().catch(() => [] as AssignableDepartment[]),
      adminUsersApi.assignableBranches().catch(() => [] as AssignableBranch[]),
    ]);
    setRoles(roleRows ?? []);
    setDepartments(departmentRows ?? []);
    setBranches(branchRows ?? []);
  }, [canOpen, canRead]);

  useLoadEffect(loadMeta, [loadMeta]);

  const afterChange = useCallback(async () => {
    await load();
    // Other screens' staff pickers read rbacStore's copy.
    await reloadDirectory();
  }, [load, reloadDirectory]);

  const setActive = useCallback(
    async (row: AdminUserListItem, isActive: boolean) => {
      const name = userDisplayName(row);
      if (!isActive && !window.confirm(`Deactivate ${name}? They will not be able to sign in.`)) return;
      setBusyId(row.id);
      const done = await toast.run(() => adminUsersApi.setStatus(row.id, isActive), {
        success: `${name} ${isActive ? 'activated' : 'deactivated'}.`,
        failure: 'Could not change the status.',
        forbidden: permissionHelp('activate or deactivate users', currentUser?.role, [realmSlug('tenant:staff:update')]),
      });
      setBusyId(null);
      if (done !== null) await afterChange();
    },
    [toast, currentUser?.role, afterChange],
  );

  const remove = useCallback(
    async (row: AdminUserListItem) => {
      const name = userDisplayName(row);
      if (!window.confirm(`Delete ${name}? Their account is removed from the EMR and the pharmacy.`)) return;
      setBusyId(row.id);
      const done = await toast.run(() => adminUsersApi.remove(row.id), {
        success: `${name} deleted.`,
        failure: 'Could not delete the user.',
        forbidden: permissionHelp('delete users', currentUser?.role, [realmSlug('tenant:staff:delete')]),
      });
      setBusyId(null);
      if (done !== null) await afterChange();
    },
    [toast, currentUser?.role, afterChange],
  );

  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as UserSortColumn, SORT_DIRECTIONS));

  const isFiltered = search.trim() !== '' || roleFilter !== 'all' || status !== 'all';
  const resetFilters = () => {
    setSearch('');
    setRoleFilter('all');
    setStatus('all');
  };

  const roleOptions = useMemo(
    () => [{ value: 'all', label: 'All roles' }, ...roles.map((role) => ({ value: role.id, label: role.name }))],
    [roles],
  );

  const hasActions = canUpdate || canDelete;

  const columns = useMemo<ColumnDef<AdminUserListItem>[]>(
    () => [
      {
        id: 'profile.firstName',
        header: 'Name',
        enableSorting: true,
        meta: { className: 'font-medium text-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            {userDisplayName(row)}
            {row.id === currentUser?.id && (
              <span className="ml-2 text-[11px] uppercase tracking-wide text-info">you</span>
            )}
            {row.profile?.designation && (
              <span className="block text-[11px] font-normal text-muted-foreground">
                {row.profile.designation}
              </span>
            )}
          </>
        ),
      },
      {
        id: 'email',
        header: 'Email',
        enableSorting: true,
        meta: { className: 'text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.email,
      },
      {
        id: 'role.name',
        header: 'Role',
        enableSorting: true,
        meta: { className: 'text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.role?.name ?? '—',
      },
      {
        id: 'department',
        header: 'Department / branch',
        meta: { className: 'text-muted-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            {row.profile?.department ?? '—'}
            {row.profile?.branch && <span className="block text-[11px]">{row.profile.branch}</span>}
          </>
        ),
      },
      {
        id: 'lastLoginAt',
        header: 'Last sign-in',
        meta: { className: 'text-muted-foreground tabular-nums' },
        cell: ({ row: { original: row } }) => (row.lastLoginAt ? formatDateTime(row.lastLoginAt) : 'Never'),
      },
      {
        id: 'isActive',
        header: 'Status',
        enableSorting: true,
        meta: { className: 'text-xs' },
        cell: ({ row: { original: row } }) => <StatusPill active={row.isActive} />,
      },
      dateModifiedColumn<AdminUserListItem>((row) => row.updatedAt, { sortable: true }),
      ...(hasActions
        ? [
            {
              id: 'actions',
              header: 'Actions',
              meta: { align: 'center' },
              cell: ({ row: { original: row } }) => {
                if (busyId === row.id) {
                  return <Loader2 className="inline w-3.5 h-3.5 animate-spin text-muted-foreground" />;
                }
                const name = userDisplayName(row);
                const isSelf = row.id === currentUser?.id;
                return (
                  <RowActions
                    label={`Actions for ${name}`}
                    actions={[
                      {
                        label: 'Edit',
                        icon: Pencil,
                        onSelect: () => setEditingId(row.id),
                        hidden: !canUpdate,
                      },
                      {
                        label: 'Sessions',
                        icon: MonitorSmartphone,
                        title: 'Sessions - where they are signed in',
                        href: `/admin/sessions?user=${encodeURIComponent(row.id)}`,
                        hidden: !canUpdate || isSelf,
                      },
                      {
                        label: row.isActive ? 'Deactivate' : 'Activate',
                        icon: Power,
                        title: isSelf && row.isActive ? 'You cannot deactivate your own account' : undefined,
                        // users.service refuses it; not offered.
                        disabled: isSelf && row.isActive,
                        onSelect: () => void setActive(row, !row.isActive),
                        hidden: !canUpdate,
                      },
                      {
                        label: 'Delete',
                        icon: Trash2,
                        tone: 'danger',
                        separatorBefore: true,
                        title: isSelf ? 'You cannot delete your own account' : undefined,
                        disabled: isSelf,
                        onSelect: () => void remove(row),
                        hidden: !canDelete,
                      },
                    ]}
                  />
                );
              },
            } satisfies ColumnDef<AdminUserListItem>,
          ]
        : []),
    ],
    [busyId, canDelete, canUpdate, currentUser?.id, hasActions, remove, setActive],
  );

  if (!canOpen) {
    return (
      <NotInRole title="User management is not part of your role">
        {permissionHelp('manage users', currentUser?.role, [realmSlug('tenant:staff:read')])}
      </NotInRole>
    );
  }

  if (!canRead) {
    return (
      <PermissionNote>
        {permissionHelp('see the staff list', currentUser?.role, [realmSlug('tenant:staff:read')])} (Staff → Read)
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-4">
      <AdminHeader
        icon={UsersIcon}
        title="Users"
        description="Everyone who can sign in to the clinic - the same accounts as the EMR's Team → Staff. A change here shows there, and the other way round."
        actions={
          canCreate && (
            <button type="button" onClick={() => setIsAdding(true)} className={buttonClass.primary}>
              <Plus className="w-4 h-4" />
              Add a user
            </button>
          )
        }
      />

      {!canCreate && !canUpdate && !canDelete && (
        <PermissionNote>
          Read-only: your role can see staff but not change them. Adding, editing and removing
          users are the Staff → Create, Update and Delete permissions in Team → Roles.
        </PermissionNote>
      )}

      {loadError && <Notice tone="danger">{loadError}</Notice>}

      <div className="space-y-3">
        <DataTableToolbar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Name, email, department or designation…"
          filters={
            <>
              <DataTableFilter
                label="Filter by role"
                value={roleFilter}
                onChange={setRoleFilter}
                options={roleOptions}
                className="w-full sm:w-44"
              />
              <DataTableFilter
                label="Filter by status"
                value={status}
                onChange={(value) => setStatus(value as UserStatusFilter)}
                options={STATUS_OPTIONS}
              />
            </>
          }
          isFiltered={isFiltered}
          onReset={resetFilters}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
        />

        <DataTable
          columns={columns}
          data={rows}
          getRowId={(row) => row.id}
          loading={isLoading}
          noun="users"
          stickyLastColumn={hasActions}
          total={total}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          sort={sort}
          onSort={onSort}
          emptyState={isFiltered ? 'No user matches these filters.' : 'No users yet.'}
        />
      </div>

      {(isAdding || editingId) && (
        <UserFormModal
          userId={editingId}
          roles={roles}
          departments={departments}
          branches={branches}
          onClose={() => {
            setIsAdding(false);
            setEditingId(null);
          }}
          onSaved={async () => {
            setIsAdding(false);
            setEditingId(null);
            await afterChange();
          }}
        />
      )}
    </div>
  );
}

