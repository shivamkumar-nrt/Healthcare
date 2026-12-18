import assert from 'node:assert/strict';
import test from 'node:test';

import {
  canRevokeOwnRow,
  hasOtherSessions,
  relativeAge,
  sessionGates,
  userIdFromQuery,
} from './sessions';

test('sessionGates: staff view needs staff read, revoke needs read and update', () => {
  const held = (slugs: string[]) => (slug: string) => slugs.includes(slug);

  assert.deepEqual(sessionGates(held([])), { canViewStaff: false, canRevokeStaff: false });
  assert.deepEqual(sessionGates(held(['tenant:staff:read'])), {
    canViewStaff: true,
    canRevokeStaff: false,
  });
  assert.deepEqual(sessionGates(held(['tenant:staff:read', 'tenant:staff:update'])), {
    canViewStaff: true,
    canRevokeStaff: true,
  });
  // Update alone cannot revoke on a list the role cannot open.
  assert.deepEqual(sessionGates(held(['tenant:staff:update'])), {
    canViewStaff: false,
    canRevokeStaff: false,
  });
});

test('relativeAge', () => {
  const now = Date.parse('2026-09-24T10:00:00.000Z');
  assert.equal(relativeAge(null, now), null);
  assert.equal(relativeAge('not a date', now), null);
  assert.equal(relativeAge('2026-09-24T09:59:40.000Z', now), 'just now');
  assert.equal(relativeAge('2026-09-24T10:05:00.000Z', now), 'just now');
  assert.equal(relativeAge('2026-09-24T09:48:00.000Z', now), '12 min ago');
  assert.equal(relativeAge('2026-09-24T07:00:00.000Z', now), '3 h ago');
  assert.equal(relativeAge('2026-09-23T09:00:00.000Z', now), '1 day ago');
  assert.equal(relativeAge('2026-09-21T09:00:00.000Z', now), '3 days ago');
});

test('the current session is never offered for revoke', () => {
  assert.equal(canRevokeOwnRow({ current: true }), false);
  assert.equal(canRevokeOwnRow({ current: false }), true);
});

test('hasOtherSessions counts the total, not just the page', () => {
  assert.equal(hasOtherSessions([{ current: true }], 1), false);
  assert.equal(hasOtherSessions([{ current: true }], 2), true);
  assert.equal(hasOtherSessions([{ current: false }], 1), true);
  assert.equal(hasOtherSessions([], 0), false);
});

test('userIdFromQuery accepts only a uuid', () => {
  assert.equal(
    userIdFromQuery(' 0190f3a0-0000-7000-8000-0000000000c1 '),
    '0190f3a0-0000-7000-8000-0000000000c1',
  );
  assert.equal(userIdFromQuery('../etc'), null);
  assert.equal(userIdFromQuery(null), null);
});
