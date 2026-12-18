/**
 * Tenant access checks, over whatever manifest the API supplied.
 *
 * This file used to *be* the manifest: 63 plan features, 246 permission-to-
 * feature mappings, 171 route rules and a module gate, all written out by hand
 * and duplicated in two other files that had to be edited in step. They were
 * not, which is how a page reached the role editor with no tab behind it and a
 * route rule came to be shadowed by a duplicate of itself.
 *
 * What is left here is only the logic. Every fact it reads arrives from
 * `GET /navigation/tenant-manifest` and is compiled once by
 * `compileTenantNavigationManifest`. Nothing about the application's shape is
 * written down below this line.
 *
 * Everything fails closed. An empty manifest has no route rules, a path that
 * matches no rule is refused, and a permission whose plan feature cannot be
 * resolved is refused — so a caller that runs before the manifest lands, or
 * against a manifest missing an entry, shows too little rather than too much.
 * The security boundary is the backend's `PermissionGuard` regardless; these
 * checks decide only what is worth showing.
 */

import type {
  TenantAccessManifest,
  TenantNavigationModuleDefinition,
} from "./tenant-navigation-manifest";

export type TenantNavigationTab = {
  id: string;
  /**
   * Set when the tab opens a separately deployed app rather than a route here.
   *
   * Such a tab has no path in this build, so the route rules - which fail
   * closed on an unmatched path - would refuse it to everybody. It is admitted
   * by its own `permission` instead.
   */
  externalApp?: string;
  /** The permission that grants the tab. Only read for an external tab. */
  permission?: string;
};

export type TenantNavigationModule<TTab extends TenantNavigationTab> = {
  id: string;
  tabs: TTab[];
};

function normalizeTenantPath(pathname: string): string {
  const [pathOnly] = pathname.split(/[?#]/, 1);
  if (!pathOnly) return "/";

  let normalized = pathOnly.startsWith("/") ? pathOnly : `/${pathOnly}`;
  if (normalized === "/tenant-dashboard") {
    return "/dashboard/overview";
  }
  if (normalized.startsWith("/tenant-dashboard/")) {
    normalized = `/${normalized.slice("/tenant-dashboard/".length)}`;
  }
  if (normalized.endsWith("/") && normalized !== "/") {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
}

/**
 * Whether the set contains a permission.
 *
 * The suffix match exists because some callers pass an unqualified
 * `feature:action` while the set holds a fully qualified
 * `tenant:feature:action`.
 */
export function hasPermissionSlug(
  permissionSlugs: Set<string>,
  requiredPermission: string,
): boolean {
  if (permissionSlugs.has(requiredPermission)) {
    return true;
  }

  for (const slug of permissionSlugs) {
    if (slug.endsWith(`:${requiredPermission}`)) {
      return true;
    }
  }

  return false;
}

export function hasAnyTenantPermission(
  access: TenantAccessManifest,
  permissionSlugs: Set<string>,
  requiredPermissions: readonly string[],
  planFeatureSlugs?: Set<string>,
): boolean {
  return requiredPermissions.some((permission) =>
    hasTenantPermissionAndFeature(
      access,
      permissionSlugs,
      permission,
      planFeatureSlugs,
    ),
  );
}

export function canAccessTenantPath(
  access: TenantAccessManifest,
  pathname: string,
  permissionSlugs: Set<string>,
  planFeatureSlugs?: Set<string>,
): boolean {
  const normalized = normalizeTenantPath(pathname);

  if (
    access.accountPrefixes.some(
      (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
    )
  ) {
    return true;
  }

  // First-wins, so a narrower rule must precede the broader one it carves out
  // of. The manifest preserves declaration order for exactly this reason.
  const matchedRule = access.routeRules.find((rule) =>
    rule.pattern.test(normalized),
  );

  if (!matchedRule) {
    return false;
  }

  return hasAnyTenantPermission(
    access,
    permissionSlugs,
    matchedRule.required,
    planFeatureSlugs,
  );
}

export function canShowTenantAction(
  access: TenantAccessManifest,
  actionKey: string,
  permissionSlugs: Set<string>,
  planFeatureSlugs?: Set<string>,
): boolean {
  const required = access.actionPermissions[actionKey];
  if (!required) {
    return false;
  }
  return hasAnyTenantPermission(
    access,
    permissionSlugs,
    required,
    planFeatureSlugs,
  );
}

export function hasTenantPermissionAndFeature(
  access: TenantAccessManifest,
  permissionSlugs: Set<string>,
  requiredPermission: string,
  planFeatureSlugs?: Set<string>,
): boolean {
  if (!hasPermissionSlug(permissionSlugs, requiredPermission)) {
    return false;
  }

  if (!planFeatureSlugs) {
    return true;
  }

  const requirement = resolveTenantFeatureRequirement(
    access,
    requiredPermission,
  );
  if (requirement.type === "essential") {
    return true;
  }

  if (requirement.type === "denied") {
    return false;
  }

  return planFeatureSlugs.has(requirement.slug);
}

/**
 * Which plan feature a permission needs, if any.
 *
 * Resolution fails closed: a `tenant:` slug that is neither mapped explicitly
 * nor decomposable into a known feature is denied. That is deliberate — an
 * unmapped permission must not quietly bypass entitlement — but it means a
 * missing map entry hides a screen from every tenant on every plan, which is
 * why the backend spec asserts that every tab's permission resolves.
 */
function resolveTenantFeatureRequirement(
  access: TenantAccessManifest,
  permissionSlug: string,
):
  | { type: "feature"; slug: string }
  | { type: "essential" }
  | { type: "denied" } {
  if (!permissionSlug.startsWith("tenant:")) {
    return { type: "essential" };
  }

  const explicitFeature = access.explicitPermissionFeatureMap[permissionSlug];
  if (explicitFeature) {
    return { type: "feature", slug: explicitFeature };
  }

  if (
    access.essentialPermissionSlugs.has(permissionSlug) ||
    access.essentialPermissionPrefixes.some((prefix) =>
      permissionSlug.startsWith(prefix),
    )
  ) {
    return { type: "essential" };
  }

  const withoutActor = permissionSlug.slice("tenant:".length);
  const separatorIndex = withoutActor.lastIndexOf(":");
  if (separatorIndex === -1) {
    return { type: "denied" };
  }

  const candidate = `${withoutActor.slice(0, separatorIndex)}.${withoutActor.slice(
    separatorIndex + 1,
  )}`;

  if (access.planFeatureSlugs.has(candidate)) {
    return { type: "feature", slug: candidate };
  }

  return { type: "denied" };
}

/** Whether the user may see this module in navigation at all. */
export function canSeeTenantModule(
  access: TenantAccessManifest,
  moduleId: string,
  permissionSlugs: Set<string>,
  planFeatureSlugs?: Set<string>,
): boolean {
  const required = access.modules.find(
    (entry) => entry.id === moduleId,
  )?.accessPermissions;
  if (!required) {
    return true;
  }

  return hasAnyTenantPermission(
    access,
    permissionSlugs,
    required,
    planFeatureSlugs,
  );
}

/**
 * Whether a navigation tab is worth showing.
 *
 * Ordinary tabs are decided by the route rule for their path, which is also
 * what guards the page itself - one answer for "may they see it" and "may they
 * open it". A tab that opens another app has no path here, and the route rules
 * fail closed, so it is decided by the permission the manifest put on it. Not
 * a weaker check: that permission is enforced by the other app's own API on
 * every call it makes.
 */
export function canSeeTenantNavigationTab<TTab extends TenantNavigationTab>(
  access: TenantAccessManifest,
  moduleId: string,
  tab: TTab,
  permissionSlugs: Set<string>,
  planFeatureSlugs?: Set<string>,
): boolean {
  if (tab.externalApp) {
    return tab.permission
      ? hasAnyTenantPermission(
          access,
          permissionSlugs,
          [tab.permission],
          planFeatureSlugs,
        )
      : false;
  }

  return canAccessTenantPath(
    access,
    `/${moduleId}/${tab.id}`,
    permissionSlugs,
    planFeatureSlugs,
  );
}

export function filterTenantNavigationModules<
  TModule extends TenantNavigationModule<TTab>,
  TTab extends TenantNavigationTab,
>(
  access: TenantAccessManifest,
  modules: TModule[],
  permissionSlugs: Set<string>,
  planFeatureSlugs?: Set<string>,
): TModule[] {
  return modules
    .filter((module) =>
      canSeeTenantModule(access, module.id, permissionSlugs, planFeatureSlugs),
    )
    .map((module) => ({
      ...module,
      tabs: module.tabs.filter((tab) =>
        canSeeTenantNavigationTab(
          access,
          module.id,
          tab,
          permissionSlugs,
          planFeatureSlugs,
        ),
      ),
    }))
    .filter((module) => module.tabs.length > 0);
}

/**
 * The app this user actually works in, if it is not this one.
 *
 * A pharmacist belongs at the counter, which is its own app now. They are not
 * recognised by having *nothing* here - this role can still search patients,
 * so "nothing here" was never true of them - but by holding the permission
 * that is the job, and not holding what an administrator holds.
 *
 * Same shape as `isTenantDoctorUser` deliberately. The second half is the part
 * that matters: an owner can dispense, because an owner can do everything, and
 * without it every sign-in would throw them out of their own EMR and onto the
 * till.
 */
export function getTenantExternalWorkplaceApp(
  access: TenantAccessManifest,
  permissionSlugs: Set<string>,
  planFeatureSlugs?: Set<string>,
): string | null {
  for (const workplace of access.externalWorkplaces) {
    const worksThere = hasAnyTenantPermission(
      access,
      permissionSlugs,
      [workplace.permission],
      planFeatureSlugs,
    );
    if (!worksThere) {
      continue;
    }

    const administers = workplace.adminSignalPermissions.some((slug) =>
      hasPermissionSlug(permissionSlugs, slug),
    );
    if (administers) {
      continue;
    }

    return workplace.app;
  }

  return null;
}

/**
 * The app a user should be sent to when this one has nothing for them.
 *
 * A pharmacist's only module is Pharmacy, and Pharmacy is dormant here - so
 * `getFirstPermittedTenantPath` finds no page they may open and answers with
 * the account screen. That is a dead end: they can reach their own profile and
 * nothing else, on a sign-in that was meant to put them at the counter.
 *
 * So before falling back to the account screen, ask whether the only thing
 * they can reach is another app. Returns the first such app in manifest order,
 * or null when a real page is available - a user with any page of their own
 * stays here, which is why an administrator is not swept off to the counter
 * for holding a dispensing permission.
 */
export function getFirstPermittedExternalApp<
  TModule extends TenantNavigationModule<TTab>,
  TTab extends TenantNavigationTab,
>(
  access: TenantAccessManifest,
  modules: TModule[],
  permissionSlugs: Set<string>,
  planFeatureSlugs?: Set<string>,
): string | null {
  const permitted = filterTenantNavigationModules(
    access,
    modules,
    permissionSlugs,
    planFeatureSlugs,
  );

  // A page of their own wins. This only answers for somebody who has none.
  const hasOwnPage = permitted.some((entry) =>
    entry.tabs.some((tab) => !tab.externalApp),
  );
  if (hasOwnPage) {
    return null;
  }

  // Named `entry` rather than `module`: Next refuses a binding called `module`
  // here, and the rule is right - it shadows the CommonJS global.
  for (const entry of permitted) {
    for (const tab of entry.tabs) {
      if (tab.externalApp) {
        return tab.externalApp;
      }
    }
  }

  return null;
}

export function getFirstPermittedTenantPath<
  TModule extends TenantNavigationModule<TTab>,
  TTab extends TenantNavigationTab,
>(
  access: TenantAccessManifest,
  modules: TModule[],
  permissionSlugs: Set<string>,
  planFeatureSlugs?: Set<string>,
): string {
  const permitted = filterTenantNavigationModules(
    access,
    modules,
    permissionSlugs,
    planFeatureSlugs,
  );

  // A landing path has to be a path. A tab that opens another app is not one,
  // so it is skipped here however far up the list it sits - otherwise a
  // pharmacist whose first permitted tab is the counter terminal would be sent
  // to a route this build does not contain.
  const firstModule = permitted.find((module) =>
    module.tabs.some((tab) => !tab.externalApp),
  );
  const firstTab = firstModule?.tabs.find((tab) => !tab.externalApp);

  if (!firstModule || !firstTab) {
    return "/account/profile";
  }

  return `/${firstModule.id}/${firstTab.id}`;
}

/**
 * A "doctor" is a prescribing clinician who does not administer the tenant.
 *
 * Doctors do not see the clinic-wide "Overview" tab and land on their own
 * dashboard or on Appointments instead; admins (who also hold consultation
 * permissions) and every other staff role keep Overview.
 */
export function isTenantDoctorUser(
  access: TenantAccessManifest,
  permissionSlugs: Set<string>,
): boolean {
  if (!access.doctorClinicalPermission) {
    return false;
  }
  if (!hasPermissionSlug(permissionSlugs, access.doctorClinicalPermission)) {
    return false;
  }

  return !access.doctorAdminSignalPermissions.some((slug) =>
    hasPermissionSlug(permissionSlugs, slug),
  );
}

/**
 * Which module a permission belongs to, so the role editor can file every
 * permission under the module it affects instead of in a flat list.
 */
export function resolvePermissionModule(
  access: TenantAccessManifest,
  slug: string,
): string | null {
  // The mapped answer is only usable if it names a module the manifest still
  // declares; an unrecognised id falls through to the prefix table rather than
  // being treated as unmappable.
  const direct = access.permissionModuleMap[slug];
  if (direct && access.knownModuleIds.has(direct)) {
    return direct;
  }

  const prefixed = access.permissionModulePrefixes.find((entry) =>
    slug.startsWith(entry.prefix),
  );
  return prefixed ? prefixed.moduleId : null;
}

/** Module ids withheld from the role editor entirely, though still enforced. */
export function hiddenRoleEditorModuleIds(
  access: TenantAccessManifest,
): ReadonlySet<string> {
  return new Set(
    access.modules
      .filter((entry) => entry.hiddenFromRoleEditor)
      .map((entry) => entry.id),
  );
}

export type { TenantNavigationModuleDefinition };
