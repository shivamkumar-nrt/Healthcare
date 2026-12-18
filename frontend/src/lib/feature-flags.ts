/**
 * Environment-driven switches for the tenant shell.
 *
 * This file used to carry two module/tab lists as well — a fourteen-entry
 * `TENANT_DASHBOARD_MODULE_IDS` and a seven-entry `OPD_TAB_IDS`, each a
 * hand-maintained copy of part of the navigation tree. Both are gone: the tree
 * arrives from `GET /navigation/tenant-manifest`, and tester mode narrows the
 * shell to whatever that manifest declares rather than to a second list that
 * could disagree with it.
 */

export interface TenantTesterModeConfig {
  enabled: boolean;
  /** Where tester mode lands; its first segment names the module it opens. */
  defaultRoute: string;
}

export function getTenantTesterModeConfig(): TenantTesterModeConfig {
  return {
    enabled: process.env.NEXT_PUBLIC_TENANT_OPD_ONLY === "true",
    defaultRoute: "/opd/dashboard",
  };
}
