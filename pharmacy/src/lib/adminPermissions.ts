/**
 * The rules behind the Administration screens (Users, Roles, Permissions),
 * kept free of React so they are tested once.
 *
 * These screens edit the same records the EMR's Team → Staff and Team → Roles
 * pages do, through the same endpoints, so every rule here mirrors either a
 * backend decorator / service check or the EMR's own editor:
 *
 *   - which permission slugs each write needs (the `@RequirePermission` on
 *     users.controller.ts and roles.controller.ts);
 *   - which roles are locked (roles.service.ts `assertRoleUpdatable` /
 *     `assertRoleDeletable`);
 *   - how the permission catalogue is grouped (the EMR's
 *     `role-permission-tree.helpers.ts`, driven by the same navigation
 *     manifest the backend serves);
 *   - which slugs a role save may carry (only what `GET roles/permissions`
 *     offers - anything else is refused by `resolvePermissions`).
 *
 * Nothing here is a security boundary. The backend re-checks every call; this
 * decides what is worth putting on screen.
 */

// ---------------------------------------------------------------------------
// Write gates - the exact slugs each endpoint's decorator accepts
// ---------------------------------------------------------------------------

/**
 * Any one slug in a list is enough, as in `PermissionGuard`. The `admin:` ones
 * are the platform namespace; a clinic user holds the `tenant:` ones, but both
 * are listed so this reads the same as the decorator it mirrors.
 */
export const ADMIN_ENDPOINT_SLUGS = {
  /** users.controller.ts: list, get, meta/roles, meta/departments, meta/branches */
  staffRead: ['admin:user:read', 'tenant:staff:read', 'tenant:pharmacy.staff:read'],
  /** users.controller.ts: POST /users */
  staffCreate: ['admin:user:create', 'tenant:staff:create', 'tenant:pharmacy.staff:create'],
  /** users.controller.ts: PUT /users/:id and PATCH /users/:id/status */
  staffUpdate: [
    'admin:user:update',
    'admin:user:edit',
    'tenant:staff:update',
    'tenant:pharmacy.staff:update',
  ],
  /** users.controller.ts: DELETE /users/:id */
  staffDelete: ['admin:user:delete', 'tenant:staff:delete', 'tenant:pharmacy.staff:delete'],
  /** roles.controller.ts: GET /roles, /roles/:id, /roles/permissions */
  roleRead: ['admin:role:read', 'tenant:role:read', 'tenant:pharmacy.roles:read'],
  /** roles.controller.ts: POST /roles */
  roleCreate: ['admin:role:create', 'tenant:role:create', 'tenant:pharmacy.roles:create'],
  /** roles.controller.ts: PUT /roles/:id */
  roleUpdate: ['admin:role:update', 'tenant:role:update', 'tenant:pharmacy.roles:update'],
  /** roles.controller.ts: DELETE /roles/:id */
  roleDelete: ['admin:role:delete', 'tenant:role:delete', 'tenant:pharmacy.roles:delete'],
  /** audit-log.controller.ts: GET /audit/logs and /audit/logs/export */
  auditRead: ['tenant:analytics.reports:operations', 'tenant:dashboard:read'],
  /**
   * audit-log.service.ts: the `view=login-history` of the same two routes,
   * which also asks for one of these - a dashboard reader is refused.
   */
  loginHistoryRead: ['tenant:staff:read', 'tenant:analytics.reports:operations'],
} as const satisfies Record<string, readonly string[]>;

export type AdminEndpoint = keyof typeof ADMIN_ENDPOINT_SLUGS;

/** Whether the session's slugs satisfy an endpoint's decorator. */
export function canUseEndpoint(granted: readonly string[], endpoint: AdminEndpoint): boolean {
  return ADMIN_ENDPOINT_SLUGS[endpoint].some((slug) => granted.includes(slug));
}

// ---------------------------------------------------------------------------
// Locked roles - mirrors roles.service.ts
// ---------------------------------------------------------------------------

/**
 * `isTenantAdminRoleName` in tenant-predefined-roles.ts: the owner role is
 * "Director" today and was "Owner Super Admin" / "Tenant Admin" before, and
 * the backend refuses all three, case-insensitively. (The EMR's list page only
 * greys out "Tenant Admin"; following the backend avoids offering an edit it
 * will refuse.)
 */
const TENANT_ADMIN_ROLE_NAMES = ['director', 'owner super admin', 'tenant admin'];

/**
 * The clinic owner's role. Also what makes a user clinic-wide rather than
 * branch-bound (branch-scope.service.ts `resolveScope`).
 */
export function isTenantAdminRoleName(name: string | null | undefined): boolean {
  return TENANT_ADMIN_ROLE_NAMES.includes(name?.trim().toLowerCase() ?? '');
}

export interface RoleLockInput {
  name: string;
  isPrimary: number;
}

/**
 * `assertRoleUpdatable` for a tenant user: the predefined owner role, and the
 * predefined Pharmacy Admin - the role that keeps someone able to run the
 * pharmacy.
 */
export function isRoleEditLocked(role: RoleLockInput): boolean {
  return (
    role.isPrimary === 1 &&
    (isTenantAdminRoleName(role.name) || role.name.trim().toLowerCase() === 'pharmacy admin')
  );
}

/** `assertRoleDeletable`: every predefined role. */
export function isRoleDeleteLocked(role: RoleLockInput): boolean {
  return role.isPrimary === 1;
}

/** Why a role cannot be deleted, or null when it can. */
export function roleDeleteBlocker(role: RoleLockInput & { userCount: number }): string | null {
  if (isRoleDeleteLocked(role)) return 'Predefined roles cannot be deleted.';
  // deleteRole refuses this too; saying so up front beats a 400 after a confirm.
  if (role.userCount > 0) return 'Cannot delete a role while users are assigned to it.';
  return null;
}

// ---------------------------------------------------------------------------
// Permission catalogue grouping - mirrors the EMR role editor
// ---------------------------------------------------------------------------

export interface CataloguePermission {
  slug: string;
  feature: string;
  permission: string;
  description?: string | null;
}

/** The part of `GET navigation/tenant-manifest` the grouping needs. */
export interface PermissionManifest {
  modules: ReadonlyArray<{
    id: string;
    label: string;
    hiddenFromRoleEditor?: boolean;
    tabs: ReadonlyArray<{ id: string; label: string; permission: string }>;
  }>;
  permissionModuleMap: Readonly<Record<string, string>>;
  permissionModulePrefixes: ReadonlyArray<{ prefix: string; moduleId: string }>;
}

export interface PermissionEntry extends CataloguePermission {
  /** What the checkbox says: the tab name for a page, the action otherwise. */
  label: string;
}

export interface PermissionActionGroup {
  feature: string;
  label: string;
  permissions: PermissionEntry[];
}

export interface PermissionModule {
  id: string;
  label: string;
  /** Sidebar tabs, each with the permission that shows it. */
  pages: PermissionEntry[];
  /** Everything else the module owns, grouped by feature. */
  actionGroups: PermissionActionGroup[];
  /** Every slug under this module, for the module-level switch. */
  slugs: string[];
}

export interface GroupedCatalogue {
  modules: PermissionModule[];
  /**
   * Catalogue slugs withheld from the editor (a module the manifest marks
   * `hiddenFromRoleEditor`). Not shown, but still carried on save so an edit
   * here never quietly strips them from a role.
   */
  hiddenSlugs: string[];
}

export const toTitle = (value: string): string =>
  value
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');

/** `resolvePermissionModule` in the EMR's tenant-permissions.ts. */
export function resolvePermissionModule(manifest: PermissionManifest, slug: string): string | null {
  const known = new Set(manifest.modules.map((entry) => entry.id));
  const direct = manifest.permissionModuleMap[slug];
  if (direct && known.has(direct)) return direct;
  const prefixed = manifest.permissionModulePrefixes.find((entry) => slug.startsWith(entry.prefix));
  return prefixed ? prefixed.moduleId : null;
}

/**
 * Without the manifest (it failed to load) the catalogue is still grouped
 * sensibly: `nav.opd.appointments` under OPD, `pharmacy.inventory` under
 * Pharmacy. Nothing is dropped either way.
 */
function fallbackModuleId(feature: string): string {
  const parts = feature.split('.');
  return parts[0] === 'nav' && parts[1] ? parts[1] : parts[0] || 'other';
}

const OTHER_MODULE_ID = 'other';

/**
 * The catalogue as modules → pages and action groups, the shape the EMR's
 * role editor shows. Works on slugs throughout, so a role reads back exactly
 * the checkboxes it holds (the EMR's form folds `update` into `edit`, which
 * this has no need to copy).
 */
export function groupPermissionCatalogue(
  catalogue: readonly CataloguePermission[],
  manifest: PermissionManifest | null,
): GroupedCatalogue {
  const bySlug = new Map<string, CataloguePermission>();
  for (const item of catalogue) {
    if (!bySlug.has(item.slug)) bySlug.set(item.slug, item);
  }

  const modules: PermissionModule[] = [];
  const byId = new Map<string, PermissionModule>();
  const claimed = new Set<string>();
  const hidden = new Set(
    (manifest?.modules ?? []).filter((entry) => entry.hiddenFromRoleEditor).map((entry) => entry.id),
  );
  const hiddenSlugs: string[] = [];

  const moduleFor = (id: string, label: string): PermissionModule => {
    let entry = byId.get(id);
    if (!entry) {
      entry = { id, label, pages: [], actionGroups: [], slugs: [] };
      byId.set(id, entry);
      modules.push(entry);
    }
    return entry;
  };

  if (manifest) {
    for (const navModule of manifest.modules) {
      if (hidden.has(navModule.id)) {
        // Its tabs are withheld with it, rather than falling through to "Other".
        for (const tab of navModule.tabs) {
          if (bySlug.has(tab.permission) && !claimed.has(tab.permission)) {
            claimed.add(tab.permission);
            hiddenSlugs.push(tab.permission);
          }
        }
        continue;
      }
      const entry = moduleFor(navModule.id, navModule.label);
      for (const tab of navModule.tabs) {
        const permission = bySlug.get(tab.permission);
        // A tab whose permission the backend does not publish is skipped: a
        // box that could never take effect is worse than none.
        if (!permission || claimed.has(permission.slug)) continue;
        claimed.add(permission.slug);
        entry.pages.push({ ...permission, label: tab.label });
        entry.slugs.push(permission.slug);
      }
    }
  }

  const labelFor = (id: string) =>
    manifest?.modules.find((entry) => entry.id === id)?.label ?? toTitle(id);

  for (const permission of bySlug.values()) {
    if (claimed.has(permission.slug)) continue;
    let moduleId: string;
    if (manifest) {
      const resolved = resolvePermissionModule(manifest, permission.slug);
      if (resolved && hidden.has(resolved)) {
        hiddenSlugs.push(permission.slug);
        continue;
      }
      moduleId = resolved && manifest.modules.some((entry) => entry.id === resolved) ? resolved : OTHER_MODULE_ID;
    } else {
      moduleId = fallbackModuleId(permission.feature);
    }
    const entry = moduleFor(moduleId, moduleId === OTHER_MODULE_ID ? 'Other' : labelFor(moduleId));
    let group = entry.actionGroups.find((item) => item.feature === permission.feature);
    if (!group) {
      group = { feature: permission.feature, label: toTitle(permission.feature), permissions: [] };
      entry.actionGroups.push(group);
    }
    group.permissions.push({ ...permission, label: toTitle(permission.permission) });
    entry.slugs.push(permission.slug);
  }

  for (const entry of modules) {
    entry.actionGroups.sort((a, b) => a.label.localeCompare(b.label));
  }

  // "Other" last, whatever order it was created in.
  const ordered = [
    ...modules.filter((entry) => entry.id !== OTHER_MODULE_ID),
    ...modules.filter((entry) => entry.id === OTHER_MODULE_ID),
  ];

  return {
    modules: ordered.filter((entry) => entry.slugs.length > 0),
    hiddenSlugs,
  };
}

/** Case-insensitive match on a module's label, tab labels, features and slugs. */
export function filterModules(modules: readonly PermissionModule[], term: string): PermissionModule[] {
  const needle = term.trim().toLowerCase();
  if (!needle) return [...modules];
  const hit = (entry: PermissionEntry) =>
    [entry.label, entry.slug, entry.feature, entry.description ?? '']
      .some((value) => value.toLowerCase().includes(needle));

  const result: PermissionModule[] = [];
  for (const entry of modules) {
    if (entry.label.toLowerCase().includes(needle)) {
      result.push(entry);
      continue;
    }
    const pages = entry.pages.filter(hit);
    const actionGroups = entry.actionGroups
      .map((group) =>
        group.label.toLowerCase().includes(needle)
          ? group
          : { ...group, permissions: group.permissions.filter(hit) },
      )
      .filter((group) => group.permissions.length > 0);
    if (pages.length || actionGroups.length) {
      result.push({
        ...entry,
        pages,
        actionGroups,
        slugs: [...pages, ...actionGroups.flatMap((group) => group.permissions)].map((p) => p.slug),
      });
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Selections
// ---------------------------------------------------------------------------

/** Adds or removes several slugs at once (module and group switches). */
export function setSlugs(selected: readonly string[], slugs: readonly string[], on: boolean): string[] {
  const next = new Set(selected);
  for (const slug of slugs) {
    if (on) next.add(slug);
    else next.delete(slug);
  }
  return [...next];
}

export function toggleSlug(selected: readonly string[], slug: string): string[] {
  return selected.includes(slug) ? selected.filter((item) => item !== slug) : [...selected, slug];
}

export function countSelected(selected: readonly string[], slugs: readonly string[]): number {
  const set = new Set(selected);
  return slugs.filter((slug) => set.has(slug)).length;
}

/**
 * The slugs a role save may carry, and the ones it cannot.
 *
 * `resolvePermissions` refuses the whole save over any slug the catalogue does
 * not offer (Tenant-Admin-only and branch-workspace permissions among them),
 * so a role that holds one can only be saved without it. The EMR editor drops
 * them silently; this returns them so the screen can say so.
 */
export function savableSlugs(
  selected: readonly string[],
  catalogueSlugs: ReadonlySet<string>,
): { slugs: string[]; dropped: string[] } {
  const unique = [...new Set(selected.map((slug) => slug.trim()).filter(Boolean))];
  return {
    slugs: unique.filter((slug) => catalogueSlugs.has(slug)).sort(),
    dropped: unique.filter((slug) => !catalogueSlugs.has(slug)).sort(),
  };
}

// ---------------------------------------------------------------------------
// Permission matrix
// ---------------------------------------------------------------------------

/** Role id → the slugs it holds. */
export type GrantMatrix = Readonly<Record<string, readonly string[]>>;

export function toggleMatrixCell(matrix: GrantMatrix, roleId: string, slug: string): Record<string, string[]> {
  return { ...cloneMatrix(matrix), [roleId]: toggleSlug(matrix[roleId] ?? [], slug) };
}

export function cloneMatrix(matrix: GrantMatrix): Record<string, string[]> {
  return Object.fromEntries(Object.entries(matrix).map(([id, slugs]) => [id, [...slugs]]));
}

export interface RoleGrantChange {
  roleId: string;
  added: string[];
  removed: string[];
  /** What `PUT roles/:id` receives as `permissionSlugs`. */
  next: string[];
  /** Held before, cannot be saved (see `savableSlugs`). */
  dropped: string[];
  /** Why this role cannot be saved as it stands, or null. */
  error: string | null;
}

/**
 * One entry per role whose grants differ between the loaded matrix and the
 * edited one - the saves the Permissions screen has to make.
 */
export function diffMatrix(
  original: GrantMatrix,
  draft: GrantMatrix,
  catalogueSlugs: ReadonlySet<string>,
): RoleGrantChange[] {
  const changes: RoleGrantChange[] = [];
  for (const roleId of Object.keys(draft)) {
    const before = new Set(original[roleId] ?? []);
    const after = new Set(draft[roleId] ?? []);
    const added = [...after].filter((slug) => !before.has(slug)).sort();
    const removed = [...before].filter((slug) => !after.has(slug)).sort();
    if (!added.length && !removed.length) continue;
    const { slugs, dropped } = savableSlugs([...after], catalogueSlugs);
    changes.push({
      roleId,
      added,
      removed,
      next: slugs,
      dropped,
      // resolvePermissions: "At least one permission must be selected."
      error: slugs.length === 0 ? 'A role needs at least one permission.' : null,
    });
  }
  return changes;
}

// ---------------------------------------------------------------------------
// The pharmacy's own vocabulary (rbacStore's ALL_PERMISSIONS)
// ---------------------------------------------------------------------------

export interface PharmacyKeyDefinition {
  key: string;
  label: string;
  slugs: readonly string[];
}

/** Slug → the pharmacy keys it grants (any one slug grants a key). */
export function pharmacyKeysBySlug(
  definitions: readonly PharmacyKeyDefinition[],
): Map<string, PharmacyKeyDefinition[]> {
  const map = new Map<string, PharmacyKeyDefinition[]>();
  for (const definition of definitions) {
    for (const slug of definition.slugs) {
      const list = map.get(slug) ?? [];
      list.push(definition);
      map.set(slug, list);
    }
  }
  return map;
}

/** Whether a set of slugs grants a pharmacy key - `hasAccess` for a role. */
export function grantsPharmacyKey(held: readonly string[], definition: PharmacyKeyDefinition): boolean {
  return definition.slugs.some((slug) => held.includes(slug));
}

// ---------------------------------------------------------------------------
// Role form - CreateRoleDto / UpdateRoleDto, and the EMR editor's checks
// ---------------------------------------------------------------------------

export interface RoleFormValues {
  name: string;
  description: string;
  permissionSlugs: string[];
}

export type RoleFormErrors = Partial<Record<keyof RoleFormValues, string>>;

/** `@MinLength(2) @MaxLength(80)` name, `@MaxLength(500)` description, one permission at least. */
export function validateRoleForm(values: RoleFormValues): RoleFormErrors {
  const errors: RoleFormErrors = {};
  const name = values.name.trim();
  if (name.length < 2) errors.name = 'Role name must be at least 2 characters.';
  else if (name.length > 80) errors.name = 'Role name cannot exceed 80 characters.';
  if (values.description.trim().length > 500) errors.description = 'Description cannot exceed 500 characters.';
  if (values.permissionSlugs.length === 0) errors.permissionSlugs = 'Select at least one permission.';
  return errors;
}

/**
 * Which field an API refusal is about - the EMR editor's
 * `mapApiValidationError`, with one order fixed: "permission" is checked
 * before "name", because "Invalid permission slugs for tenant namespace" has
 * "name" inside "namespace" and the EMR puts that error on the name field.
 */
export function roleErrorField(message: string): keyof RoleFormValues | null {
  const lowered = message.toLowerCase();
  if (lowered.includes('permission')) return 'permissionSlugs';
  if (/\bname\b/.test(lowered)) return 'name';
  if (lowered.includes('description')) return 'description';
  return null;
}
