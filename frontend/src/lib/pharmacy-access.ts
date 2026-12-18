/**
 * Whether a hospital user may be handed over to the pharmacy app.
 *
 * Branches the hospital gave to an outside operator, or runs no pharmacy at,
 * are not its staff's (GET pharmacy/branch-access). A pharmacist whose every
 * branch is one of those is stopped here at sign-in, with the reason on the
 * login screen, instead of being sent to the pharmacy app only to be turned
 * away there.
 */

/** The `?denied=` value the login screen reads. */
export const PHARMACY_ACCESS_DENIED = "pharmacy";

export const PHARMACY_ACCESS_DENIED_MESSAGE =
  "You don't have access to this pharmacy.";

/** True when the user has branches and the hospital runs the pharmacy at none of them. */
export function isPharmacyAccessDenied(
  branchIds: readonly string[],
  closedBranchIds: readonly string[],
): boolean {
  if (branchIds.length === 0) return false;
  const closed = new Set(closedBranchIds);
  return branchIds.every((id) => closed.has(id));
}
