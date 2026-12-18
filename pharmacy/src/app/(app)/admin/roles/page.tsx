'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Eye, Loader2, Lock, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { count } from '@/lib/format';
import { useDebouncedLoadEffect, useLoadEffect } from '@/lib/useLoadEffect';
import { usePageState } from '@/lib/usePagination';
import { pageCount } from '@/lib/pagination';
import { sortParam, toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { permissionHelp } from '@/lib/permissionHelp';
import { realmSlug } from '@/lib/staffRealm';
import {
  canUseEndpoint,
  groupPermissionCatalogue,
  isRoleEditLocked,
  roleDeleteBlocker,
  type GroupedCatalogue,
  type PermissionManifest,
} from '@/lib/adminPermissions';
import {
  adminNavigationApi,
  adminRolesApi,
  type AdminRole,
  type PermissionCatalogue,
  type RoleKindFilter,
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
import { AdminHeader, NotInRole } from '@/components/admin/AdminParts';
import { RoleFormModal } from '@/components/admin/RoleFormModal';

/** ROLES_PAGINATION_CONFIG.sortableColumns. */
type RoleSortColumn = 'name' | 'isPrimary' | 'createdAt' | 'updatedAt';

const SORT_DIRECTIONS: SortDirections<RoleSortColumn> = {
  name: 'ASC',
  isPrimary: 'DESC',
  createdAt: 'DESC',
  updatedAt: 'DESC',
};

const DEFAULT_SORT: TableSort<RoleSortColumn> = { column: 'updatedAt', direction: 'DESC' };

const KIND_OPTIONS = [
  { value: 'all', label: 'All roles' },
  { value: 'primary', label: 'Predefined' },
  { value: 'custom', label: 'Custom' },
];

type Dialog = { mode: 'create' } | { mode: 'edit' | 'view'; role: AdminRole } | null;

/**
 * Administration → Roles: the clinic's roles and what each may do.
 *
 * The EMR's Team → Roles, on the same `/roles` API. Reading needs role read;
 * create, edit and delete are shown only with role:create / role:update /
 * role:delete (roles.controller.ts). The owner role cannot be edited and no
 * predefined role deleted (roles.service.ts), so those actions are not offered.
 */
export default function AdminRolesPage() {
  const { currentUser, hasAccess, permissionSlugs, reloadDirectory } = useRBAC();
  const toast = useToast();
  const canOpen = hasAccess('CAN_MANAGE_RBAC');
  const canRead = canUseEndpoint(permissionSlugs, 'roleRead');
  const canCreate = canUseEndpoint(permissionSlugs, 'roleCreate');
  const canUpdate = canUseEndpoint(permissionSlugs, 'roleUpdate');
  const canDelete = canUseEndpoint(permissionSlugs, 'roleDelete');

  const [rows, setRows] = useState<AdminRole[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<RoleKindFilter>('all');
  const [sort, setSort] = usePersistentSort('admin.roles', DEFAULT_SORT, SORT_DIRECTIONS);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);

  const [catalogue, setCatalogue] = useState<PermissionCatalogue | null>(null);
  const [manifest, setManifest] = useState<PermissionManifest | null>(null);
  const [catalogueError, setCatalogueError] = useState<string | null>(null);

  const { page, pageSize, setPage, setPageSize } = usePageState(
    `${search.trim()}|${kind}|${sortParam(sort)}`,
  );

  const load = useCallback(async () => {
    if (!canOpen || !canRead) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setLoadError(null);
    try {
      const result = await adminRolesApi.list({
        search,
        kind,
        page,
        limit: pageSize,
        sortBy: sortParam(sort),
      });
      const lastPage = pageCount(result.meta.totalItems, pageSize);
      if (result.data.length === 0 && page > lastPage) {
        setPage(lastPage);
        return;
      }
      setRows(result.data);
      setTotal(result.meta.totalItems);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not load roles.');
    } finally {
      setIsLoading(false);
    }
  }, [canOpen, canRead, search, kind, page, pageSize, sort, setPage]);

  useDebouncedLoadEffect(load, [load], 300);

  const loadCatalogue = useCallback(async () => {
    if (!canOpen || !canRead) return;
    setCatalogueError(null);
    try {
      const [permissions, nav] = await Promise.all([
        adminRolesApi.permissions(),
        // Only groups the checkboxes; without it they are grouped by feature.
        adminNavigationApi.manifest().catch(() => null),
      ]);
      setCatalogue(permissions);
      setManifest(nav);
    } catch (error) {
      setCatalogueError(error instanceof Error ? error.message : 'Could not load the permission list.');
    }
  }, [canOpen, canRead]);

  useLoadEffect(loadCatalogue, [loadCatalogue]);

  const grouped = useMemo<GroupedCatalogue>(
    () => groupPermissionCatalogue(catalogue?.permissions ?? [], manifest),
    [catalogue, manifest],
  );
  const catalogueSlugs = useMemo(
    () => new Set((catalogue?.permissions ?? []).map((permission) => permission.slug)),
    [catalogue],
  );

  const remove = useCallback(
    async (role: AdminRole) => {
      if (!window.confirm(`Delete the ${role.name} role? This cannot be undone.`)) return;
      setBusyId(role.id);
      const done = await toast.run(() => adminRolesApi.remove(role.id), {
        success: `${role.name} deleted.`,
        failure: 'Could not delete the role.',
        forbidden: permissionHelp('delete roles', currentUser?.role, [realmSlug('tenant:role:delete')]),
      });
      setBusyId(null);
      if (done !== null) {
        await load();
        await reloadDirectory();
      }
    },
    [toast, currentUser?.role, load, reloadDirectory],
  );

  const onSaved = async (saved: AdminRole) => {
    setDialog(null);
    // The EMR re-reads the session after a role save. Here, changing your own
    // role changes what this app may show, and the session is only read on
    // load - so reload rather than leave the menu out of date.
    if (saved.id === currentUser?.roleId) {
      window.location.reload();
      return;
    }
    await load();
    await reloadDirectory();
  };

  const openDialog = useCallback(
    async (next: Exclude<Dialog, null>) => {
      if (!catalogue) {
        toast.error(catalogueError ?? 'The permission list is still loading.');
        return;
      }
      if (next.mode === 'create') {
        setDialog(next);
        return;
      }
      // Read fresh, as the EMR editor does: the list row may be minutes old.
      setBusyId(next.role.id);
      try {
        setDialog({ mode: next.mode, role: await adminRolesApi.get(next.role.id) });
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Could not open the role.');
      } finally {
        setBusyId(null);
      }
    },
    [catalogue, catalogueError, toast],
  );

  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as RoleSortColumn, SORT_DIRECTIONS));

  const isFiltered = search.trim() !== '' || kind !== 'all';
  const resetFilters = () => {
    setSearch('');
    setKind('all');
  };

  const columns = useMemo<ColumnDef<AdminRole>[]>(
    () => [
      {
        id: 'name',
        header: 'Role',
        enableSorting: true,
        meta: { className: 'font-medium text-foreground' },
        cell: ({ row: { original: role } }) => (
          <>
            <span className="inline-flex items-center gap-1.5">
              {role.name}
              {isRoleEditLocked(role) && <Lock className="w-3 h-3 text-muted-foreground" aria-label="Locked" />}
              {role.id === currentUser?.roleId && (
                <span className="text-[11px] uppercase tracking-wide text-info">yours</span>
              )}
            </span>
            {role.description && (
              <span className="block max-w-xs truncate text-[11px] font-normal text-muted-foreground">
                {role.description}
              </span>
            )}
          </>
        ),
      },
      {
        id: 'isPrimary',
        header: 'Type',
        enableSorting: true,
        meta: { className: 'text-xs text-muted-foreground' },
        cell: ({ row: { original: role } }) => (role.isPrimary === 1 ? 'Predefined' : 'Custom'),
      },
      {
        id: 'userCount',
        header: 'Users',
        meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: role } }) => count(role.userCount),
      },
      {
        id: 'permissions',
        header: 'Permissions',
        meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: role } }) => count(role.permissions?.length ?? 0),
      },
      dateModifiedColumn<AdminRole>((role) => role.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: role } }) => {
          if (busyId === role.id) {
            return <Loader2 className="inline w-3.5 h-3.5 animate-spin text-muted-foreground" />;
          }
          const editLocked = isRoleEditLocked(role);
          const deleteBlocker = roleDeleteBlocker(role);
          const canEdit = canUpdate && !editLocked;
          return (
            <RowActions
              label={`Actions for ${role.name}`}
              actions={[
                {
                  label: 'Edit',
                  icon: Pencil,
                  onSelect: () => void openDialog({ mode: 'edit', role }),
                  hidden: !canEdit,
                },
                {
                  label: 'View',
                  icon: Eye,
                  title: editLocked ? 'The owner role is locked; view only' : undefined,
                  onSelect: () => void openDialog({ mode: 'view', role }),
                  hidden: canEdit,
                },
                {
                  label: 'Delete',
                  icon: Trash2,
                  tone: 'danger',
                  separatorBefore: true,
                  title: deleteBlocker ?? undefined,
                  disabled: Boolean(deleteBlocker),
                  onSelect: () => void remove(role),
                  hidden: !canDelete,
                },
              ]}
            />
          );
        },
      },
    ],
    [busyId, canDelete, canUpdate, currentUser?.roleId, openDialog, remove],
  );

  if (!canOpen) {
    return (
      <NotInRole title="Role management is not part of your role">
        {permissionHelp('manage roles', currentUser?.role, [realmSlug('tenant:role:read')])}
      </NotInRole>
    );
  }

  if (!canRead) {
    return (
      <PermissionNote>
        {permissionHelp('see the roles', currentUser?.role, [realmSlug('tenant:role:read')])} (Role → Read)
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-4">
      <AdminHeader
        icon={ShieldCheck}
        title="Roles"
        description="What each kind of staff member may do - the same roles as the EMR's Team → Roles. A role's permissions apply in both apps."
        actions={
          canCreate && (
            <button type="button" onClick={() => void openDialog({ mode: 'create' })} className={buttonClass.primary}>
              <Plus className="w-4 h-4" />
              Create a role
            </button>
          )
        }
      />

      {!canCreate && !canUpdate && !canDelete && (
        <PermissionNote>
          Read-only: your role can see roles but not change them. Creating, editing and deleting
          roles are the Role → Create, Update and Delete permissions in Team → Roles.
        </PermissionNote>
      )}

      {catalogueError && <Notice tone="danger">{catalogueError}</Notice>}

      {loadError && <Notice tone="danger">{loadError}</Notice>}

      <div className="space-y-3">
        <DataTableToolbar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Role name or description…"
          filters={
            <DataTableFilter
              label="Filter by type"
              value={kind}
              onChange={(value) => setKind(value as RoleKindFilter)}
              options={KIND_OPTIONS}
            />
          }
          isFiltered={isFiltered}
          onReset={resetFilters}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
        />

        <DataTable
          columns={columns}
          data={rows}
          getRowId={(role) => role.id}
          loading={isLoading}
          noun="roles"
          total={total}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          sort={sort}
          onSort={onSort}
          emptyState={isFiltered ? 'No role matches these filters.' : 'No roles yet.'}
        />
      </div>

      {dialog && (
        <RoleFormModal
          key={dialog.mode === 'create' ? 'create' : `${dialog.mode}-${dialog.role.id}`}
          role={dialog.mode === 'create' ? null : dialog.role}
          readOnly={dialog.mode === 'view'}
          catalogue={grouped}
          catalogueSlugs={catalogueSlugs}
          onClose={() => setDialog(null)}
          onSaved={onSaved}
        />
      )}
    </div>
  );
}
