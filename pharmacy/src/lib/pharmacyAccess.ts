/**
 * Whether a hospital user may use the pharmacy app at all.
 *
 * Branches the hospital handed to an outside operator, or runs no pharmacy
 * at, are not the hospital staff's (GET pharmacy/branch-access). A user whose
 * every branch is one of those has no pharmacy here, and is stopped at sign
 * in rather than let into an app with nothing to work on. An operator's own
 * login never has a closed branch.
 */

import { apiGetSafe } from './http';

/** The `?denied=` value the login page reads to say why the user was sent back. */
export const PHARMACY_ACCESS_DENIED = 'pharmacy';

export const PHARMACY_ACCESS_DENIED_MESSAGE = "You don't have access to this pharmacy.";

/** True when the user has branches and the hospital runs the pharmacy at none of them. */
export function isPharmacyAccessDenied(branchIds: readonly string[], closedBranchIds: readonly string[]): boolean {
  if (branchIds.length === 0) return false;
  const closed = new Set(closedBranchIds);
  return branchIds.every((id) => closed.has(id));
}

export interface BranchAccess {
  /** The branch ids the hospital does not run; none when the check cannot be made. */
  closedBranchIds: string[];
  /**
   * An operator's login: the hospital branches it runs the pharmacy at, shown
   * as its location. Null for the hospital's own staff.
   */
  operatorLocations: string[] | null;
}

export async function loadBranchAccess(): Promise<BranchAccess> {
  const access = await apiGetSafe<{
    closedBranches?: Array<{ branchId: string }>;
    operatorLocations?: string[] | null;
  } | null>('/pharmacy/branch-access', null);
  return {
    closedBranchIds: (access?.closedBranches ?? []).map((row) => row.branchId),
    operatorLocations: access?.operatorLocations ?? null,
  };
}

/** Asked right after sign in, before the app opens. Fails open: a lookup problem never locks anyone out. */
export async function checkPharmacyAccess(): Promise<boolean> {
  const [branches, closed] = await Promise.all([
    apiGetSafe<Array<{ id: string; isActive?: boolean }>>('/branches/meta/options', []),
    loadBranchAccess(),
  ]);
  const ids = (branches ?? []).filter((row) => row.isActive !== false).map((row) => row.id);
  return !isPharmacyAccessDenied(ids, closed.closedBranchIds);
}
