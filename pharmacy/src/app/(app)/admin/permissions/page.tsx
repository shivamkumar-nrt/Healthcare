'use client';

import React, { useCallback, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  KeyRound,
  Loader2,
  Lock,
  Pencil,
  RefreshCw,
  Save,
  Search,
  Undo2,
} from 'lucide-react';
import { ALL_PERMISSIONS, useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { ApiError } from '@/lib/http';
import { count } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { permissionHelp } from '@/lib/permissionHelp';
import { realmSlug } from '@/lib/staffRealm';
import {
  canUseEndpoint,
  cloneMatrix,
  diffMatrix,
  filterModules,
  grantsPharmacyKey,
  groupPermissionCatalogue,
  isRoleEditLocked,
  pharmacyKeysBySlug,
  toggleMatrixCell,
  type GrantMatrix,
  type PermissionEntry,
  type PermissionManifest,
} from '@/lib/adminPermissions';
import {
  adminNavigationApi,
  adminRolesApi,
  type AdminRole,
  type PermissionCatalogue,
} from '@/lib/api/adminApi';
import { PermissionNote } from '@/components/PermissionNote';
import { Notice, buttonClass, inputClass } from '@/components/ui/form';
import { AdminHeader, NotInRole } from '@/components/admin/AdminParts';

function toMatrix(roles: readonly AdminRole[]): Record<string, string[]> {
  return Object.fromEntries(
    roles.map((role) => [role.id, (role.permissions ?? []).map((permission) => permission.slug)]),
  );
}

/**
 * Administration → Permissions: every permission against every role.
 *
 * Read-only until Edit is pressed; each role whose column changed is then
 * saved with `PUT /roles/:id { permissionSlugs }` - the role update the Roles
 * screen and the EMR's role editor make. Edit needs role:update
 * (roles.controller.ts); the owner role's column stays locked
 * (roles.service.ts `assertRoleUpdatable`).
 *
 * The top table answers the pharmacy's own question - which of this app's
 * permission keys (rbacStore `ALL_PERMISSIONS`) each role ends up with - and
 * follows the edits as they are made.
 */
export default function AdminPermissionsPage() {
  const { currentUser, hasAccess, permissionSlugs } = useRBAC();
  const toast = useToast();
  const canOpen = hasAccess('CAN_MANAGE_RBAC');
  const canRead = canUseEndpoint(permissionSlugs, 'roleRead');
  const canUpdate = canUseEndpoint(permissionSlugs, 'roleUpdate');

  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [catalogue, setCatalogue] = useState<PermissionCatalogue | null>(null);
  const [manifest, setManifest] = useState<PermissionManifest | null>(null);
  const [original, setOriginal] = useState<Record<string, string[]>>({});
  const [draft, setDraft] = useState<Record<string, string[]>>({});
  const [isEditing, setIsEditing] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState<Set<string>>(() => new Set());

  const load = useCallback(async () => {
    if (!canOpen || !canRead) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setLoadError(null);
    try {
      const [roleRows, permissions, nav] = await Promise.all([
        adminRolesApi.listAll(),
        adminRolesApi.permissions(),
        adminNavigationApi.manifest().catch(() => null),
      ]);
      setRoles(roleRows);
      setCatalogue(permissions);
      setManifest(nav);
      const matrix = toMatrix(roleRows);
      setOriginal(matrix);
      setDraft(cloneMatrix(matrix));
      setIsEditing(false);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not load roles and permissions.');
    } finally {
      setIsLoading(false);
    }
  }, [canOpen, canRead]);

  useLoadEffect(load, [load]);

  const grouped = useMemo(
    () => groupPermissionCatalogue(catalogue?.permissions ?? [], manifest),
    [catalogue, manifest],
  );
  const catalogueSlugs = useMemo(
    () => new Set((catalogue?.permissions ?? []).map((permission) => permission.slug)),
    [catalogue],
  );
  const keysBySlug = useMemo(() => pharmacyKeysBySlug(ALL_PERMISSIONS), []);
  const shownModules = useMemo(() => filterModules(grouped.modules, term), [grouped, term]);
  const changes = useMemo(
    () => diffMatrix(original, draft, catalogueSlugs),
    [original, draft, catalogueSlugs],
  );
  const roleName = (id: string) => roles.find((role) => role.id === id)?.name ?? id;
  const blocked = changes.filter((change) => change.error);
  const searching = term.trim().length > 0;
  const grid: GrantMatrix = isEditing ? draft : original;

  const toggleModule = (id: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const discard = () => {
    setDraft(cloneMatrix(original));
    setIsEditing(false);
  };

  const save = async () => {
    if (blocked.length) {
      toast.error(`${roleName(blocked[0].roleId)}: ${blocked[0].error}`);
      return;
    }
    setIsSaving(true);
    const saved: string[] = [];
    const failed: string[] = [];
    const nextOriginal = cloneMatrix(original);
    // One role at a time, so a refusal names the role it belongs to and the
    // roles before it stay saved.
    for (const change of changes) {
      try {
        const updated = await adminRolesApi.update(change.roleId, { permissionSlugs: change.next });
        nextOriginal[change.roleId] = (updated?.permissions ?? []).map((permission) => permission.slug);
        saved.push(change.roleId);
      } catch (error) {
        if (error instanceof ApiError && error.isForbidden) {
          failed.push(`${roleName(change.roleId)}: ${permissionHelp('edit roles', currentUser?.role, [realmSlug('tenant:role:update')])}`);
        } else {
          failed.push(`${roleName(change.roleId)}: ${error instanceof Error ? error.message : 'not saved'}`);
        }
      }
    }
    setIsSaving(false);
    setOriginal(nextOriginal);
    // Unsaved columns keep their edits so they can be fixed and retried.
    setDraft((current) => {
      const next = cloneMatrix(current);
      for (const id of saved) next[id] = [...nextOriginal[id]];
      return next;
    });
    if (saved.length) {
      toast.success(`Saved ${count(saved.length)} role${saved.length === 1 ? '' : 's'}.`);
    }
    if (failed.length) {
      toast.error(failed.join(' · '));
      return;
    }
    setIsEditing(false);
    // Your own role changed: the session's permissions are read on load.
    if (currentUser?.roleId && saved.includes(currentUser.roleId)) {
      window.location.reload();
    }
  };

  if (!canOpen) {
    return (
      <NotInRole title="Permission management is not part of your role">
        {permissionHelp('manage permissions', currentUser?.role, [realmSlug('tenant:role:read')])}
      </NotInRole>
    );
  }

  if (!canRead) {
    return (
      <PermissionNote>
        {permissionHelp('see roles and permissions', currentUser?.role, [realmSlug('tenant:role:read')])} (Role → Read)
      </PermissionNote>
    );
  }

  const cell = (role: AdminRole, entry: PermissionEntry) => {
    const on = (grid[role.id] ?? []).includes(entry.slug);
    const locked = isRoleEditLocked(role);
    const changed = isEditing && on !== (original[role.id] ?? []).includes(entry.slug);
    return (
      <td
        key={role.id}
        className={`px-2 py-1.5 text-center ${changed ? 'bg-warning/15' : ''}`}
      >
        {isEditing && !locked ? (
          <input
            type="checkbox"
            checked={on}
            onChange={() => setDraft((current) => toggleMatrixCell(current, role.id, entry.slug))}
            aria-label={`${role.name}: ${entry.label}`}
            className="h-4 w-4 accent-primary"
          />
        ) : on ? (
          <Check className="inline w-4 h-4 text-success-emphasis" aria-label="Granted" />
        ) : (
          <span className="text-muted-foreground/40" aria-label="Not granted">
            ·
          </span>
        )}
      </td>
    );
  };

  const roleHeaders = roles.map((role) => (
    <th key={role.id} className="px-2 py-2 font-medium text-center align-bottom min-w-24">
      <span className="inline-flex items-center gap-1 normal-case tracking-normal text-[11px] text-foreground">
        {isRoleEditLocked(role) && <Lock className="w-3 h-3 text-muted-foreground" aria-label="Locked" />}
        {role.name}
      </span>
      {isEditing && changes.some((change) => change.roleId === role.id) && (
        <span className="block text-[10px] text-warning-emphasis">changed</span>
      )}
    </th>
  ));

  return (
    <div className="space-y-4">
      <AdminHeader
        icon={KeyRound}
        title="Permissions"
        description="Every permission against every role, as the EMR's role editor groups them. Changes are saved to the roles themselves, so they apply in the EMR too."
        actions={
          isEditing ? (
            <>
              <button type="button" onClick={discard} disabled={isSaving} className={buttonClass.secondary}>
                <Undo2 className="w-4 h-4" />
                Discard
              </button>
              <button
                type="button"
                onClick={() => void save()}
                disabled={isSaving || changes.length === 0}
                className={buttonClass.primary}
              >
                {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                {changes.length ? `Save ${count(changes.length)} role${changes.length === 1 ? '' : 's'}` : 'Save'}
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => void load()} aria-label="Refresh" className={buttonClass.secondary}>
                {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              </button>
              {canUpdate && (
                <button
                  type="button"
                  onClick={() => setIsEditing(true)}
                  disabled={isLoading || !catalogue}
                  className={buttonClass.primary}
                >
                  <Pencil className="w-4 h-4" />
                  Edit
                </button>
              )}
            </>
          )
        }
      />

      {!canUpdate && (
        <PermissionNote>
          Read-only: changing a role&apos;s permissions needs Role → Update in Team → Roles.
        </PermissionNote>
      )}

      {loadError && <Notice tone="danger">{loadError}</Notice>}

      {isEditing && changes.length > 0 && (
        <Notice tone={blocked.length ? 'danger' : 'info'}>
          <ul className="space-y-0.5">
            {changes.map((change) => (
              <li key={change.roleId}>
                <span className="font-semibold">{roleName(change.roleId)}</span>: +{count(change.added.length)} / −
                {count(change.removed.length)}
                {change.error && <span className="text-danger-emphasis"> - {change.error}</span>}
                {change.dropped.length > 0 && (
                  <span className="text-muted-foreground">
                    {' '}
                    - also loses {change.dropped.join(', ')} (not assignable to a role, so the API will
                    not keep it)
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Notice>
      )}

      {isLoading && roles.length === 0 ? (
        <p className="text-sm text-muted-foreground flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading…
        </p>
      ) : (
        <>
          <section className="bg-card border border-border rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-border">
              <h2 className="text-sm font-bold text-foreground">Pharmacy access by role</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                What each pharmacy permission is made of, and which roles hold it. A role has one
                when it holds any of the permissions listed under it.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="sticky left-0 z-10 bg-card text-left px-4 py-2 font-medium min-w-72">
                      Pharmacy permission
                    </th>
                    {roleHeaders}
                  </tr>
                </thead>
                <tbody>
                  {ALL_PERMISSIONS.map((definition) => (
                    <tr key={definition.key} className="border-t border-border">
                      <td className="sticky left-0 z-10 bg-card px-4 py-2 align-top">
                        <span className="block font-medium text-foreground">{definition.label}</span>
                        <span className="block text-[11px] text-muted-foreground">{definition.key}</span>
                        <span className="mt-1 flex flex-wrap gap-1">
                          {definition.slugs.map((slug) => (
                            <code
                              key={slug}
                              className={`rounded border px-1 text-[10px] ${
                                catalogueSlugs.has(slug)
                                  ? 'border-border bg-muted/40 text-muted-foreground'
                                  : 'border-warning/40 bg-warning/10 text-warning-emphasis'
                              }`}
                              title={
                                catalogueSlugs.has(slug)
                                  ? undefined
                                  : 'Not in the role editor’s list - no role can be given it here'
                              }
                            >
                              {slug}
                            </code>
                          ))}
                        </span>
                      </td>
                      {roles.map((role) => (
                        <td key={role.id} className="px-2 py-1.5 text-center">
                          {grantsPharmacyKey(grid[role.id] ?? [], definition) ? (
                            <Check className="inline w-4 h-4 text-success-emphasis" aria-label="Granted" />
                          ) : (
                            <span className="text-muted-foreground/40" aria-label="Not granted">
                              ·
                            </span>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="bg-card border border-border rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-foreground">All permissions</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {count(catalogueSlugs.size)} permissions in {count(grouped.modules.length)} modules,{' '}
                  {count(roles.length)} roles.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative w-72 max-w-full">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="search"
                    value={term}
                    onChange={(event) => setTerm(event.target.value)}
                    placeholder="Find a permission"
                    aria-label="Find a permission"
                    className={`${inputClass} pl-9`}
                  />
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setOpen((current) =>
                      current.size >= grouped.modules.length
                        ? new Set()
                        : new Set(grouped.modules.map((entry) => entry.id)),
                    )
                  }
                  className={buttonClass.secondary}
                >
                  {open.size >= grouped.modules.length ? 'Collapse all' : 'Expand all'}
                </button>
              </div>
            </div>
            <div className="overflow-x-auto max-h-[70vh]">
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-20 bg-muted text-[11px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="sticky left-0 z-10 bg-muted text-left px-4 py-2 font-medium min-w-72">
                      Permission
                    </th>
                    {roleHeaders}
                  </tr>
                </thead>
                {shownModules.length === 0 ? (
                  <tbody>
                    <tr>
                      <td colSpan={roles.length + 1} className="px-4 py-8 text-center text-muted-foreground">
                        No permission matches that.
                      </td>
                    </tr>
                  </tbody>
                ) : (
                  shownModules.map((entry) => {
                    const isOpen = searching || open.has(entry.id);
                    const rows = [
                      ...entry.pages.map((page) => ({ group: 'Pages', entry: page })),
                      ...entry.actionGroups.flatMap((group) =>
                        group.permissions.map((permission) => ({ group: group.label, entry: permission })),
                      ),
                    ];
                    return (
                      <tbody key={entry.id}>
                        <tr className="border-t border-border bg-muted/30">
                          <td className="sticky left-0 z-10 bg-muted px-4 py-2">
                            <button
                              type="button"
                              onClick={() => toggleModule(entry.id)}
                              aria-expanded={isOpen}
                              className="flex items-center gap-1.5 font-semibold text-foreground"
                            >
                              {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                              {entry.label}
                              <span className="text-[11px] font-normal text-muted-foreground tabular-nums">
                                {count(entry.slugs.length)}
                              </span>
                            </button>
                          </td>
                          {roles.map((role) => {
                            const held = entry.slugs.filter((slug) => (grid[role.id] ?? []).includes(slug)).length;
                            return (
                              <td key={role.id} className="px-2 py-2 text-center text-[11px] text-muted-foreground tabular-nums">
                                {held ? `${count(held)}/${count(entry.slugs.length)}` : '—'}
                              </td>
                            );
                          })}
                        </tr>
                        {isOpen &&
                          rows.map(({ group, entry: permission }, index) => {
                            const keys = keysBySlug.get(permission.slug) ?? [];
                            const firstOfGroup = index === 0 || rows[index - 1].group !== group;
                            return (
                              <tr key={permission.slug} className="border-t border-border/60 hover:bg-muted/30">
                                <td className="sticky left-0 z-10 bg-card px-4 py-1.5 pl-9">
                                  {firstOfGroup && (
                                    <span className="block text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                                      {group}
                                    </span>
                                  )}
                                  <span className="text-foreground" title={permission.description ?? undefined}>
                                    {permission.label}
                                  </span>
                                  <code className="ml-2 text-[10px] text-muted-foreground">{permission.slug}</code>
                                  {keys.length > 0 && (
                                    <span className="mt-0.5 flex flex-wrap gap-1">
                                      {keys.map((definition) => (
                                        <span
                                          key={definition.key}
                                          title={definition.label}
                                          className="rounded border border-info/30 bg-info/10 px-1 text-[10px] text-info-emphasis"
                                        >
                                          {definition.key}
                                        </span>
                                      ))}
                                    </span>
                                  )}
                                </td>
                                {roles.map((role) => cell(role, permission))}
                              </tr>
                            );
                          })}
                      </tbody>
                    );
                  })
                )}
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
