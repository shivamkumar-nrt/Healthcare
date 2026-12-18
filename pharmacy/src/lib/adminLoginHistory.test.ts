import assert from 'node:assert/strict';
import test from 'node:test';

import {
  filterLoginHistory,
  loginEventLabel,
  loginHistoryUsers,
  type LoginHistoryFilters,
  type LoginHistoryRow,
} from './adminLoginHistory';

const row = (id: string, userId: string, userName: string, local: Date, actionType: string, status = 'Success'): LoginHistoryRow => ({
  id,
  timestamp: local.toISOString(),
  userId,
  userName,
  userRole: 'Pharmacist',
  action: 'Login',
  actionType,
  ipAddress: '10.0.0.1',
  userAgent: 'Chrome',
  device: 'Desktop',
  browser: 'Chrome',
  status,
  details: '',
});

const ROWS = [
  row('1', 'u1', 'Asha', new Date(2026, 8, 20, 9, 0), 'login'),
  row('2', 'u2', 'Bala', new Date(2026, 8, 22, 23, 59), 'logout'),
  row('3', 'u1', 'Asha', new Date(2026, 8, 24, 0, 1), 'auth', 'Failed'),
];

const NONE: LoginHistoryFilters = { from: '', to: '', userId: '', eventType: '', status: '' };

test('no filters keeps everything', () => {
  assert.equal(filterLoginHistory(ROWS, NONE).length, 3);
});

test('date range is inclusive of whole local days', () => {
  const ids = filterLoginHistory(ROWS, { ...NONE, from: '2026-09-21', to: '2026-09-22' }).map((r) => r.id);
  assert.deepEqual(ids, ['2']);
  assert.deepEqual(
    filterLoginHistory(ROWS, { ...NONE, from: '2026-09-24' }).map((r) => r.id),
    ['3'],
  );
});

test('user, event type and status narrow further', () => {
  assert.deepEqual(filterLoginHistory(ROWS, { ...NONE, userId: 'u1' }).map((r) => r.id), ['1', '3']);
  assert.deepEqual(filterLoginHistory(ROWS, { ...NONE, eventType: 'logout' }).map((r) => r.id), ['2']);
  assert.deepEqual(filterLoginHistory(ROWS, { ...NONE, status: 'Failed' }).map((r) => r.id), ['3']);
});

test('user options are unique and sorted by name', () => {
  assert.deepEqual(loginHistoryUsers([ROWS[1], ...ROWS]), [
    { id: 'u1', name: 'Asha' },
    { id: 'u2', name: 'Bala' },
  ]);
});

test('event labels', () => {
  assert.equal(loginEventLabel('login'), 'Sign-in');
  assert.equal(loginEventLabel('weird'), 'weird');
});
