import { test } from 'node:test';
import assert from 'node:assert/strict';
import { realmSlug, resolveStaffRealm, rolesApiBase, staffApiBase } from './staffRealm';

test('a Director or hospital admin manages the whole staff through /users', () => {
  const realm = resolveStaffRealm([
    'tenant:staff:read',
    'tenant:pharmacy.staff:read',
    'tenant:pharmacy.dispensing:issue',
  ]);
  assert.equal(realm, 'hospital');
  assert.equal(staffApiBase(realm), '/users');
  assert.equal(rolesApiBase(realm), '/roles');
  assert.equal(realmSlug('tenant:staff:update', realm), 'tenant:staff:update');
});

test('a Pharmacy Admin manages pharmacy staff through the pharmacy endpoints', () => {
  const realm = resolveStaffRealm(['tenant:pharmacy.staff:read', 'tenant:pharmacy.roles:read']);
  assert.equal(realm, 'pharmacy');
  assert.equal(staffApiBase(realm), '/pharmacy/admin/users');
  assert.equal(rolesApiBase(realm), '/pharmacy/admin/roles');
  assert.equal(realmSlug('tenant:staff:update', realm), 'tenant:pharmacy.staff:update');
  assert.equal(realmSlug('tenant:role:create', realm), 'tenant:pharmacy.roles:create');
  assert.equal(realmSlug('tenant:pharmacy.dispensing:issue', realm), 'tenant:pharmacy.dispensing:issue');
});

test('counter staff with no admin grants fall back to the hospital realm', () => {
  assert.equal(resolveStaffRealm(['tenant:pharmacy.dispensing:issue']), 'hospital');
});
