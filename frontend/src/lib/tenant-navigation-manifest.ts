/**
 * The tenant navigation manifest, as it arrives from the API, and the compiled
 * form the access checks run against.
 *
 * Nothing in this file describes the application's navigation — it describes
 * the *shape* of a description that the backend sends. The tree itself lives in
 * `backend/src/common/constants/navigation/tenant-navigation.manifest.ts` and
 * is fetched at sign-in, so adding a tab is an edit to that one file.
 *
 * Compiling is what turns wire data into something a render path can call
 * thousands of times: regex sources become `RegExp`, arrays become `Set`s and
 * `Map`s. Doing it once per manifest rather than per call is the difference
 * between a cheap lookup and recompiling 171 patterns inside a `filter`.
 */

export type TenantNavigationGroup = {
  id: string;
  label: string;
};

export type TenantNavigationTabDefinition = {
  id: string;
  label: string;
  /** Tab-strip group; ignored unless the module declares groups. */
  group?: string;
  /** The permission the role editor's checkbox writes for this tab. */
  permission: string;
  /**
   * A separately deployed app this tab opens, instead of a route in this build.
   *
   * The id is resolved to a URL here rather than sent as one: the address
   * depends on the host the browser is already on, which the API cannot know.
   * See `resolveExternalAppUrl`.
   */
  externalApp?: string;
  /** The tab whose strip button stands for this one (it has none of its own). */
  shownUnder?: string;
};

/**
 * Somebody whose day is spent in another app entirely.
 *
 * Holding `permission` makes that app your workplace, unless you also hold one
 * of `adminSignalPermissions` - which is what separates a pharmacist from an
 * owner who merely *can* dispense.
 */
export type TenantExternalWorkplaceDefinition = {
  app: string;
  permission: string;
  adminSignalPermissions: string[];
};

export type TenantNavigationModuleDefinition = {
  id: string;
  label: string;
  /** Resolved through the icon registry; icons cannot cross the wire. */
  icon: string;
  groups?: TenantNavigationGroup[];
  tabs: TenantNavigationTabDefinition[];
  /** Hold one of these or the module is not shown in navigation at all. */
  accessPermissions?: string[];
  /** Withheld from the role editor's list, though still enforced. */
  hiddenFromRoleEditor?: boolean;
};

export type TenantRoutePermissionRuleDefinition = {
  pattern: string;
  required: string[];
};

export type TenantPermissionModulePrefix = {
  prefix: string;
  moduleId: string;
};

export type TenantNavigationModuleAlias = {
  moduleId: string;
  tabMap?: Record<string, string>;
};

/**
 * Navigation rules that are neither a tab nor a permission.
 *
 * They lived as loose constants beside the sidebar literal, which meant a URL
 * alias or a hidden tab could only be changed by editing the shell component —
 * the same coupling that made the tree four copies deep.
 */
export type TenantNavigationBehaviour = {
  moduleAliases: Record<string, TenantNavigationModuleAlias>;
  standalonePages: Record<string, string>;
  multiplePharmacyTabs: string[];
  /** Shown only when warehouse management runs godowns (absent on older servers). */
  godownTabs?: string[];
  branchWorkspaceHiddenTabs: string[];
  doctorHiddenTabs: string[];
  doctorLandingPath: string;
  pharmacyFallbackPath: string;
  posPath: string;
  accountFallbackPath: string;
};

export type CompiledTenantNavigationBehaviour = Omit<
  TenantNavigationBehaviour,
  | "multiplePharmacyTabs"
  | "godownTabs"
  | "branchWorkspaceHiddenTabs"
  | "doctorHiddenTabs"
> & {
  /** `module/tab` keys, as sets so the render path can ask in constant time. */
  multiplePharmacyTabs: ReadonlySet<string>;
  godownTabs: ReadonlySet<string>;
  branchWorkspaceHiddenTabs: ReadonlySet<string>;
  doctorHiddenTabs: ReadonlySet<string>;
};

export type TenantNavigationManifest = {
  modules: TenantNavigationModuleDefinition[];
  routeRules: TenantRoutePermissionRuleDefinition[];
  accountPrefixes: string[];
  planFeatureSlugs: string[];
  explicitPermissionFeatureMap: Record<string, string>;
  essentialPermissionPrefixes: string[];
  essentialPermissionSlugs: string[];
  permissionModuleMap: Record<string, string>;
  permissionModulePrefixes: TenantPermissionModulePrefix[];
  actionPermissions: Record<string, string[]>;
  externalWorkplaces: TenantExternalWorkplaceDefinition[];
  doctorClinicalPermission: string;
  doctorAdminSignalPermissions: string[];
  behaviour: TenantNavigationBehaviour;
};

export type CompiledRoutePermissionRule = {
  pattern: RegExp;
  required: readonly string[];
};

export type TenantAccessManifest = {
  modules: readonly TenantNavigationModuleDefinition[];
  /** First-wins, in the order the manifest declared them. */
  routeRules: readonly CompiledRoutePermissionRule[];
  accountPrefixes: readonly string[];
  planFeatureSlugs: ReadonlySet<string>;
  explicitPermissionFeatureMap: Readonly<Record<string, string>>;
  essentialPermissionPrefixes: readonly string[];
  essentialPermissionSlugs: ReadonlySet<string>;
  permissionModuleMap: Readonly<Record<string, string>>;
  permissionModulePrefixes: readonly TenantPermissionModulePrefix[];
  actionPermissions: Readonly<Record<string, readonly string[]>>;
  externalWorkplaces: readonly TenantExternalWorkplaceDefinition[];
  doctorClinicalPermission: string;
  doctorAdminSignalPermissions: readonly string[];
  behaviour: CompiledTenantNavigationBehaviour;
  /** Module ids the manifest knows, for resolving a permission to one. */
  knownModuleIds: ReadonlySet<string>;
  /**
   * Every plan feature any permission in this manifest can require.
   *
   * `planFeatureSlugs` alone is not that list — it is only what a derived
   * candidate is checked against, and an explicitly mapped permission can name
   * a feature that never appears in it. Used where a check needs the fullest
   * plan there is, so a refusal means "refused to everyone" rather than "this
   * tenant does not subscribe".
   */
  allPlanFeatureSlugs: ReadonlySet<string>;
  /** False for the empty manifest, so callers can fail closed while loading. */
  isLoaded: boolean;
};

/**
 * The manifest before one has arrived.
 *
 * Deliberately empty rather than optional: with no route rules every path
 * matches nothing, and matching nothing is a refusal. A caller that forgets to
 * wait for the real manifest therefore shows too little, never too much.
 */
export const EMPTY_TENANT_ACCESS_MANIFEST: TenantAccessManifest = {
  modules: [],
  routeRules: [],
  accountPrefixes: [],
  planFeatureSlugs: new Set(),
  explicitPermissionFeatureMap: {},
  essentialPermissionPrefixes: [],
  essentialPermissionSlugs: new Set(),
  permissionModuleMap: {},
  permissionModulePrefixes: [],
  actionPermissions: {},
  externalWorkplaces: [],
  doctorClinicalPermission: "",
  doctorAdminSignalPermissions: [],
  behaviour: {
    moduleAliases: {},
    standalonePages: {},
    multiplePharmacyTabs: new Set(),
    godownTabs: new Set(),
    branchWorkspaceHiddenTabs: new Set(),
    doctorHiddenTabs: new Set(),
    doctorLandingPath: "",
    pharmacyFallbackPath: "",
    posPath: "",
    accountFallbackPath: "/account/profile",
  },
  knownModuleIds: new Set(),
  allPlanFeatureSlugs: new Set(),
  isLoaded: false,
};

export function compileTenantNavigationManifest(
  manifest: TenantNavigationManifest,
): TenantAccessManifest {
  return {
    modules: manifest.modules,
    routeRules: manifest.routeRules.map((rule) => ({
      pattern: new RegExp(rule.pattern),
      required: rule.required,
    })),
    accountPrefixes: manifest.accountPrefixes,
    planFeatureSlugs: new Set(manifest.planFeatureSlugs),
    explicitPermissionFeatureMap: manifest.explicitPermissionFeatureMap,
    essentialPermissionPrefixes: manifest.essentialPermissionPrefixes,
    essentialPermissionSlugs: new Set(manifest.essentialPermissionSlugs),
    permissionModuleMap: manifest.permissionModuleMap,
    permissionModulePrefixes: manifest.permissionModulePrefixes,
    actionPermissions: manifest.actionPermissions,
    externalWorkplaces: manifest.externalWorkplaces ?? [],
    doctorClinicalPermission: manifest.doctorClinicalPermission,
    doctorAdminSignalPermissions: manifest.doctorAdminSignalPermissions,
    behaviour: {
      ...manifest.behaviour,
      multiplePharmacyTabs: new Set(manifest.behaviour.multiplePharmacyTabs),
      godownTabs: new Set(manifest.behaviour.godownTabs ?? []),
      branchWorkspaceHiddenTabs: new Set(
        manifest.behaviour.branchWorkspaceHiddenTabs,
      ),
      doctorHiddenTabs: new Set(manifest.behaviour.doctorHiddenTabs),
    },
    knownModuleIds: new Set(manifest.modules.map((entry) => entry.id)),
    allPlanFeatureSlugs: new Set([
      ...manifest.planFeatureSlugs,
      ...Object.values(manifest.explicitPermissionFeatureMap),
    ]),
    isLoaded: true,
  };
}

/**
 * Whether a payload is a manifest, checked before it is trusted or cached.
 *
 * A truncated or stale cached payload compiles into a manifest with no route
 * rules, which fails closed and empties the sidebar rather than erroring — a
 * failure mode that looks like a permissions bug and is very hard to place.
 * Cheaper to refuse it here and refetch.
 */
export function isTenantNavigationManifest(
  value: unknown,
): value is TenantNavigationManifest {
  if (!value || typeof value !== "object") {
    return false;
  }
  const candidate = value as Partial<TenantNavigationManifest>;
  return (
    Array.isArray(candidate.modules) &&
    candidate.modules.length > 0 &&
    Array.isArray(candidate.routeRules) &&
    candidate.routeRules.length > 0 &&
    Array.isArray(candidate.planFeatureSlugs) &&
    Array.isArray(candidate.accountPrefixes) &&
    !!candidate.explicitPermissionFeatureMap &&
    !!candidate.permissionModuleMap &&
    Array.isArray(candidate.permissionModulePrefixes) &&
    !!candidate.actionPermissions &&
    !!candidate.behaviour &&
    typeof candidate.behaviour === "object" &&
    !!candidate.behaviour.moduleAliases &&
    Array.isArray(candidate.behaviour.doctorHiddenTabs) &&
    candidate.modules.every(
      (entry) =>
        typeof entry?.id === "string" &&
        typeof entry?.label === "string" &&
        typeof entry?.icon === "string" &&
        Array.isArray(entry?.tabs),
    )
  );
}
