import assert from 'node:assert/strict';
import test from 'node:test';

import {
  canUseEndpoint,
  countSelected,
  diffMatrix,
  filterModules,
  grantsPharmacyKey,
  groupPermissionCatalogue,
  isRoleDeleteLocked,
  isRoleEditLocked,
  pharmacyKeysBySlug,
  resolvePermissionModule,
  roleDeleteBlocker,
  savableSlugs,
  setSlugs,
  roleErrorField,
  toggleMatrixCell,
  validateRoleForm,
  type CataloguePermission,
  type PermissionManifest,
} from './adminPermissions';

const perm = (feature: string, permission: string): CataloguePermission => ({
  slug: `tenant:${feature}:${permission}`,
  feature,
  permission,
});

const CATALOGUE: CataloguePermission[] = [
  perm('nav.pharmacy.pos', 'read'),
  perm('pharmacy.inventory', 'stock'),
  perm('pharmacy.inventory', 'expiry'),
  perm('pharmacy.dispensing', 'issue'),
  perm('nav.ipd.dashboard', 'read'),
  perm('ipd.admission', 'create'),
  perm('mystery.feature', 'read'),
  perm('staff', 'read'),
];

const MANIFEST: PermissionManifest = {
  modules: [
    {
      id: 'pharmacy',
      label: 'Pharmacy',
      tabs: [
        { id: 'pos', label: 'Point of Sale', permission: 'tenant:nav.pharmacy.pos:read' },
        // Not published by the backend: must not appear as a dead checkbox.
        { id: 'ghost', label: 'Ghost', permission: 'tenant:nav.pharmacy.ghost:read' },
      ],
    },
    {
      id: 'ipd',
      label: 'IPD',
      hiddenFromRoleEditor: true,
      tabs: [{ id: 'dashboard', label: 'Dashboard', permission: 'tenant:nav.ipd.dashboard:read' }],
    },
    { id: 'team', label: 'Team', tabs: [] },
  ],
  permissionModuleMap: { 'tenant:staff:read': 'team' },
  permissionModulePrefixes: [
    { prefix: 'tenant:pharmacy.', moduleId: 'pharmacy' },
    { prefix: 'tenant:ipd.', moduleId: 'ipd' },
  ],
};

test('write gates are the decorators: any one listed slug is enough', () => {
  assert.equal(canUseEndpoint(['tenant:staff:update'], 'staffUpdate'), true);
  assert.equal(canUseEndpoint(['tenant:staff:read'], 'staffUpdate'), false);
  assert.equal(canUseEndpoint(['tenant:role:update'], 'roleUpdate'), true);
  assert.equal(canUseEndpoint(['tenant:role:read'], 'roleCreate'), false);
  assert.equal(canUseEndpoint(['tenant:dashboard:read'], 'auditRead'), true);
  // Other people's sign-ins are not a dashboard permission.
  assert.equal(canUseEndpoint(['tenant:dashboard:read'], 'loginHistoryRead'), false);
  assert.equal(canUseEndpoint(['tenant:staff:read'], 'loginHistoryRead'), true);
  assert.equal(canUseEndpoint(['tenant:analytics.reports:operations'], 'loginHistoryRead'), true);
});

test('locked roles follow roles.service: owner role cannot be edited, no predefined role deleted', () => {
  assert.equal(isRoleEditLocked({ name: 'Director', isPrimary: 1 }), true);
  assert.equal(isRoleEditLocked({ name: ' tenant admin ', isPrimary: 1 }), true);
  assert.equal(isRoleEditLocked({ name: 'Owner Super Admin', isPrimary: 1 }), true);
  // A custom role that happens to share the name is the clinic's own.
  assert.equal(isRoleEditLocked({ name: 'Director', isPrimary: 0 }), false);
  assert.equal(isRoleEditLocked({ name: 'Pharmacist', isPrimary: 1 }), false);
  assert.equal(isRoleDeleteLocked({ name: 'Pharmacist', isPrimary: 1 }), true);
  assert.equal(isRoleDeleteLocked({ name: 'Counter', isPrimary: 0 }), false);
});

test('a role with users cannot be deleted, and says why', () => {
  assert.match(roleDeleteBlocker({ name: 'Counter', isPrimary: 0, userCount: 2 }) ?? '', /users are assigned/);
  assert.match(roleDeleteBlocker({ name: 'Pharmacist', isPrimary: 1, userCount: 0 }) ?? '', /Predefined/);
  assert.equal(roleDeleteBlocker({ name: 'Counter', isPrimary: 0, userCount: 0 }), null);
});

test('module resolution: explicit map first, then prefix, unknown modules ignored', () => {
  assert.equal(resolvePermissionModule(MANIFEST, 'tenant:staff:read'), 'team');
  assert.equal(resolvePermissionModule(MANIFEST, 'tenant:pharmacy.inventory:stock'), 'pharmacy');
  assert.equal(resolvePermissionModule(MANIFEST, 'tenant:mystery.feature:read'), null);
  const stale = { ...MANIFEST, permissionModuleMap: { 'tenant:staff:read': 'gone' } };
  assert.equal(resolvePermissionModule(stale, 'tenant:staff:read'), null);
});

test('grouping with the manifest: tabs as pages, the rest as actions, hidden modules withheld', () => {
  const { modules, hiddenSlugs } = groupPermissionCatalogue(CATALOGUE, MANIFEST);
  const ids = modules.map((entry) => entry.id);
  assert.deepEqual(ids, ['pharmacy', 'team', 'other']);

  const pharmacy = modules[0];
  assert.deepEqual(pharmacy.pages.map((page) => page.label), ['Point of Sale']);
  assert.deepEqual(
    pharmacy.actionGroups.map((group) => group.label),
    ['Pharmacy Dispensing', 'Pharmacy Inventory'],
  );
  assert.equal(pharmacy.slugs.length, 4);

  assert.deepEqual(modules[2].slugs, ['tenant:mystery.feature:read']);
  assert.deepEqual(hiddenSlugs.sort(), ['tenant:ipd.admission:create', 'tenant:nav.ipd.dashboard:read']);
  // Every catalogue slug is either shown or explicitly withheld - none lost.
  const shown = modules.flatMap((entry) => entry.slugs);
  const accounted = new Set([...shown, ...hiddenSlugs]);
  assert.equal(accounted.size, CATALOGUE.length);
});

test('grouping without the manifest still places everything', () => {
  const { modules, hiddenSlugs } = groupPermissionCatalogue(CATALOGUE, null);
  assert.deepEqual(hiddenSlugs, []);
  const pharmacy = modules.find((entry) => entry.id === 'pharmacy');
  assert.ok(pharmacy);
  assert.equal(pharmacy.slugs.length, 4);
  assert.equal(modules.flatMap((entry) => entry.slugs).length, CATALOGUE.length);
});

test('search narrows to matching permissions and keeps module switches honest', () => {
  const { modules } = groupPermissionCatalogue(CATALOGUE, MANIFEST);
  const hits = filterModules(modules, 'expiry');
  assert.equal(hits.length, 1);
  assert.deepEqual(hits[0].slugs, ['tenant:pharmacy.inventory:expiry']);
  assert.equal(filterModules(modules, '').length, modules.length);
});

test('selection helpers', () => {
  const next = setSlugs(['a'], ['b', 'c'], true);
  assert.deepEqual(next.sort(), ['a', 'b', 'c']);
  assert.deepEqual(setSlugs(next, ['a', 'b'], false), ['c']);
  assert.equal(countSelected(['a', 'c'], ['a', 'b', 'c']), 2);
});

test('only catalogue slugs are saved; the rest are reported, not silently lost', () => {
  const catalogue = new Set(['tenant:a:read', 'tenant:b:read']);
  const result = savableSlugs(['tenant:b:read', ' tenant:a:read', 'tenant:branch:admin', 'tenant:a:read'], catalogue);
  assert.deepEqual(result.slugs, ['tenant:a:read', 'tenant:b:read']);
  assert.deepEqual(result.dropped, ['tenant:branch:admin']);
});

test('matrix diff: one save per changed role, with the full next set', () => {
  const catalogue = new Set(['x', 'y', 'z']);
  const original = { r1: ['x'], r2: ['y'], r3: ['z', 'legacy'] };
  let draft = toggleMatrixCell(original, 'r1', 'y');
  draft = toggleMatrixCell(draft, 'r2', 'y');
  // Toggled twice is no change at all.
  draft = toggleMatrixCell(draft, 'r3', 'x');
  draft = toggleMatrixCell(draft, 'r3', 'x');
  // The original is untouched.
  assert.deepEqual(original.r1, ['x']);

  const changes = diffMatrix(original, draft, catalogue);
  assert.deepEqual(
    changes.map((change) => change.roleId),
    ['r1', 'r2'],
  );
  assert.deepEqual(changes[0], {
    roleId: 'r1',
    added: ['y'],
    removed: [],
    next: ['x', 'y'],
    dropped: [],
    error: null,
  });
  // Emptying a role is refused by the API; the diff says so before saving.
  assert.equal(changes[1].next.length, 0);
  assert.match(changes[1].error ?? '', /at least one permission/);
});

test('matrix diff reports legacy slugs a changed role will lose', () => {
  const changes = diffMatrix({ r: ['x', 'legacy'] }, { r: ['x', 'legacy', 'y'] }, new Set(['x', 'y']));
  assert.deepEqual(changes[0].next, ['x', 'y']);
  assert.deepEqual(changes[0].dropped, ['legacy']);
});

test('pharmacy keys: which keys a slug feeds, and whether a role holds a key', () => {
  const definitions = [
    { key: 'CAN_MANAGE_RBAC', label: 'RBAC', slugs: ['tenant:role:read', 'tenant:staff:read'] },
    { key: 'CAN_OPEN_SETTINGS', label: 'Settings', slugs: ['tenant:role:read', 'tenant:pharmacy.inventory:stock'] },
  ];
  const bySlug = pharmacyKeysBySlug(definitions);
  assert.deepEqual(bySlug.get('tenant:role:read')?.map((d) => d.key), ['CAN_MANAGE_RBAC', 'CAN_OPEN_SETTINGS']);
  assert.equal(bySlug.has('tenant:unknown:read'), false);
  assert.equal(grantsPharmacyKey(['tenant:staff:read'], definitions[0]), true);
  assert.equal(grantsPharmacyKey(['tenant:staff:read'], definitions[1]), false);
});

test('role form: DTO limits and at least one permission', () => {
  assert.deepEqual(validateRoleForm({ name: 'Counter', description: '', permissionSlugs: ['x'] }), {});
  const errors = validateRoleForm({ name: ' a ', description: 'd'.repeat(501), permissionSlugs: [] });
  assert.deepEqual(Object.keys(errors).sort(), ['description', 'name', 'permissionSlugs']);
  assert.ok(validateRoleForm({ name: 'n'.repeat(81), description: '', permissionSlugs: ['x'] }).name);
});

test('role refusals map to the field the EMR maps them to', () => {
  assert.equal(roleErrorField('Role name already exists in this tenant.'), 'name');
  assert.equal(roleErrorField('description must be shorter than or equal to 500 characters'), 'description');
  assert.equal(roleErrorField('Invalid permission slugs for tenant namespace: x'), 'permissionSlugs');
  assert.equal(roleErrorField('Role not found'), null);
});
