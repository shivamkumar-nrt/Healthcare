/**
 * What to tell an operator whose role may not do something.
 *
 * The API's answer to a missing permission is a bare "Permission denied": it
 * names neither the permission nor where it is granted, and the role editor
 * files these under names nobody would connect to a pharmacy button (the
 * voucher permission is "Pharmacy → Pharmacy Billing → Payment"). So
 * every screen that withholds an action says, in these words, which checkbox
 * an admin ticks.
 */

/** Where each permission sits in the role editor (Team → Roles → edit role). */
export const GRANT_PATHS: Readonly<Record<string, string>> = {
  'tenant:pharmacy.billing:payment': 'Pharmacy → Pharmacy Billing → Payment',
  'tenant:pharmacy.billing:refund': 'Pharmacy → Pharmacy Billing → Refund',
  'tenant:pharmacy.inventory:stock': 'Pharmacy → Pharmacy Inventory → Stock',
  'tenant:pharmacy.inventory:expiry': 'Pharmacy → Pharmacy Inventory → Expiry',
  'tenant:pharmacy.dispensing:issue': 'Pharmacy → Pharmacy Dispensing → Issue',
  'tenant:pharmacy.accounting:read': 'Pharmacy → Pharmacy Accounting → Read',
  'tenant:pharmacy.costs:read': 'Pharmacy → Pharmacy Costs → Read',
  'tenant:pharmacy.batches:update': 'Pharmacy → Pharmacy Batches → Update',
  'tenant:pharmacy.admin:manage': 'Pharmacy → Pharmacy Admin → Manage',
  'tenant:pharmacy:multi-location': 'Pharmacy → Pharmacy → Multi-location',
  'tenant:pharmacy.inventory:purchase': 'Pharmacy → Pharmacy Inventory → Purchase',
  'tenant:pharmacy.substitutions:approve': 'Pharmacy → Pharmacy Substitutions → Approve',
  'tenant:patient.registration:search': 'Patients → Patient Registration → Search',
  'tenant:patient.registration:create': 'Patients → Patient Registration → Create',
};

/**
 * "The Pharmacist role cannot record money received. An admin can allow it in
 * Team → Roles → edit Pharmacist → Pharmacy → Pharmacy Billing → Payment."
 *
 * `slugs` are the permissions the API accepts for the action, any one of which
 * is enough; each is offered as an alternative.
 */
export function permissionHelp(
  action: string,
  roleName: string | null | undefined,
  slugs: readonly string[],
): string {
  const role = roleName?.trim();
  const who = role ? `The ${role} role` : 'Your role';
  const editRole = role ? `edit ${role}` : 'edit the role';
  const places = slugs
    .map((slug) => GRANT_PATHS[slug])
    .filter((path): path is string => Boolean(path))
    .map((path) => `Team → Roles → ${editRole} → ${path}`);
  const where = places.length
    ? `An admin can allow it in ${places.join(', or ')}.`
    : 'An admin can allow it in Team → Roles.';
  return `${who} cannot ${action}. ${where}`;
}
