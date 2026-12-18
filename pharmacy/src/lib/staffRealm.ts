/**
 * Whose staff the Administration screens manage.
 *
 * A Director or a hospital admin (anyone holding the hospital's staff or role
 * permissions) manages the clinic's whole staff from here, exactly as before:
 * the `/users` and `/roles` endpoints the EMR's Team pages use.
 *
 * A Pharmacy Admin holds only the pharmacy's own grants - `pharmacy.staff`,
 * `pharmacy.roles` - and manages only pharmacy staff, through
 * `/pharmacy/admin/users` and `/pharmacy/admin/roles`. Those return pharmacy
 * people and pharmacy roles alone; the backend enforces it, this just points
 * the screens at the right door.
 *
 * Set once from the signed-in profile (rbacStore), read by the API clients.
 */

export type StaffRealm = 'hospital' | 'pharmacy';

const HOSPITAL_SLUGS = ['tenant:staff:read', 'tenant:role:read'];
const PHARMACY_SLUGS = ['tenant:pharmacy.staff:read', 'tenant:pharmacy.roles:read'];

export function resolveStaffRealm(slugs: readonly string[]): StaffRealm {
  if (HOSPITAL_SLUGS.some((slug) => slugs.includes(slug))) return 'hospital';
  if (PHARMACY_SLUGS.some((slug) => slugs.includes(slug))) return 'pharmacy';
  return 'hospital';
}

let currentRealm: StaffRealm = 'hospital';

export function setStaffRealm(realm: StaffRealm): void {
  currentRealm = realm;
}

export function getStaffRealm(): StaffRealm {
  return currentRealm;
}

/** `/users` or `/pharmacy/admin/users`. */
export function staffApiBase(realm: StaffRealm = currentRealm): string {
  return realm === 'pharmacy' ? '/pharmacy/admin/users' : '/users';
}

/** `/roles` or `/pharmacy/admin/roles`. */
export function rolesApiBase(realm: StaffRealm = currentRealm): string {
  return realm === 'pharmacy' ? '/pharmacy/admin/roles' : '/roles';
}

/**
 * The slug the realm's endpoint is gated on: `tenant:staff:update` becomes
 * `tenant:pharmacy.staff:update` for a Pharmacy Admin, and likewise for roles.
 */
export function realmSlug(slug: string, realm: StaffRealm = currentRealm): string {
  if (realm !== 'pharmacy') return slug;
  if (slug.startsWith('tenant:staff:')) return slug.replace('tenant:staff:', 'tenant:pharmacy.staff:');
  if (slug.startsWith('tenant:role:')) return slug.replace('tenant:role:', 'tenant:pharmacy.roles:');
  return slug;
}
