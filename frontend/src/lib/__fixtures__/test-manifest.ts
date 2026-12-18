import {
  compileTenantNavigationManifest,
  type TenantAccessManifest,
  type TenantNavigationManifest,
} from "../tenant-navigation-manifest";
import {
  IN_APP_PHARMACY_DORMANT,
  TENANT_NAVIGATION_MANIFEST,
  TENANT_NAVIGATION_MANIFEST_SOURCE,
  UNBUILT_INSURANCE_TAB_IDS,
} from "../../../../backend/src/common/constants/navigation/tenant-navigation.manifest";
import { TENANT_NAVIGATION_PERMISSIONS } from "../../../../backend/src/common/constants/permissions/navigation.permissions";

/**
 * The real manifest, for tests.
 *
 * Imported from the backend rather than copied. A fixture would be a fifth
 * hand-maintained copy of the tree — the exact problem the manifest exists to
 * remove — and every one of these tests is asking "does the app behave the way
 * the manifest says", which a stale copy cannot answer.
 *
 * The backend is a separate TypeScript project; the test runner's resolver hook
 * handles the extensionless imports inside it, and Node strips the types.
 */
export const TEST_MANIFEST: TenantNavigationManifest =
  TENANT_NAVIGATION_MANIFEST as unknown as TenantNavigationManifest;

/**
 * The tree as written, before any module was put to sleep.
 *
 * `TEST_MANIFEST` is what ships, which is what the app's behaviour has to be
 * judged against. A test describing how a module is *built* - its groups, the
 * order of its tabs - belongs against this instead, or putting that module
 * dormant reads as having deleted its design.
 */
export const TEST_MANIFEST_SOURCE: TenantNavigationManifest =
  TENANT_NAVIGATION_MANIFEST_SOURCE as unknown as TenantNavigationManifest;

export const TEST_ACCESS: TenantAccessManifest =
  compileTenantNavigationManifest(TEST_MANIFEST);

/**
 * The compiled tree as written, before any module was put to sleep.
 *
 * For tests asking what a rule *means* - does this permission open that path,
 * does this feature gate it - rather than what a role can reach today. Those
 * answers are a property of the rules, and a dormant module must not read as
 * having deleted them.
 */
export const TEST_ACCESS_SOURCE: TenantAccessManifest =
  compileTenantNavigationManifest(TEST_MANIFEST_SOURCE);

/** Every `module/tab` key the manifest declares, as the shell would render it. */
export function manifestTabKeys(): string[] {
  return TEST_MANIFEST.modules.flatMap((entry) =>
    entry.tabs.map((tab) => `${entry.id}/${tab.id}`),
  );
}

/**
 * Expands a permission set the way the server does.
 *
 * Tabs that used to share one permission each carry one of their own now, and
 * both the backfill migration and the role seeder hand the new permission to
 * any role holding the one it superseded. Tests about plan gating want a
 * realistic set, not 55 slugs restated.
 *
 * `supersedes` is read from the backend catalogue rather than copied. The copy
 * this replaces was a 100-entry table in the frontend that had to be kept in
 * step by hand — one more of the duplicates the manifest exists to remove.
 */
export function withNavigationPermissions(
  permissionSlugs: Iterable<string>,
): Set<string> {
  const held = new Set(permissionSlugs);
  const expanded = new Set(held);

  for (const entry of TENANT_NAVIGATION_PERMISSIONS) {
    if (entry.supersedes.some((slug: string) => held.has(slug))) {
      expanded.add(`tenant:${entry.feature}:read`);
    }
  }

  return expanded;
}

/**
 * Whether the in-app pharmacy module is asleep.
 *
 * Re-exported so a test can say "these screens are refused *because* pharmacy
 * moved out" rather than hard-coding the consequence.
 */
export const TEST_IN_APP_PHARMACY_DORMANT: boolean = IN_APP_PHARMACY_DORMANT;

/**
 * The Insurance tabs withheld until they are built (only Claims has an API).
 *
 * Re-exported for the same reason as the flag above: a test can then say these
 * paths are refused *because* they are withheld.
 */
export const TEST_UNBUILT_INSURANCE_TAB_IDS: readonly string[] =
  UNBUILT_INSURANCE_TAB_IDS;
