/**
 * Is this the tenant's owner role?
 *
 * Two screens decided this by comparing the role name to the literal
 * `"tenant admin"` — a name the product stopped seeding two renames ago. So an
 * `Owner Super Admin` already failed the check, and the current `Director`
 * fails it too: branch creation and the clinic's own address settings were
 * hidden from the very role that owns them.
 *
 * Mirrors `isTenantAdminRoleName` on the backend, including its legacy names,
 * so the two cannot disagree about who the owner is. Kept as a list rather than
 * a single constant precisely because a tenant seeded under an older name still
 * has that role and must keep working.
 */
const TENANT_ADMIN_ROLE_NAMES = [
  "Director",
  "Owner Super Admin",
  "Tenant Admin",
] as const;

export function isTenantAdminRoleName(name?: string | null): boolean {
  const normalized = name?.trim().toLowerCase() ?? "";
  if (!normalized) {
    return false;
  }

  return TENANT_ADMIN_ROLE_NAMES.some(
    (candidate) => candidate.toLowerCase() === normalized,
  );
}
