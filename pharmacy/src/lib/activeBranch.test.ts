import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import {
  ACTIVE_BRANCH_HEADER,
  ACTIVE_CLINIC_BRANCH_STORAGE_KEY,
  NO_COUNTER_ID,
  branchWithoutCounter,
  countersInBranch,
  pickClinicBranch,
  pickCounter,
  type ClinicBranch,
} from './activeBranch';
import { apiGet, setActiveBranchHeader } from './http';
import type { PharmacyBranch } from './rbacStore';

const branch = (id: string, isPrimary = false): ClinicBranch => ({
  id,
  name: `Branch ${id}`,
  code: id.toUpperCase(),
  isPrimary,
});

const counter = (id: string, branchId: string, isDefault = false): PharmacyBranch => ({
  id,
  name: `Counter ${id}`,
  city: id.toUpperCase(),
  branchId,
  warehouseId: null,
  isDefault,
});

describe('the branch the pharmacy works in', () => {
  it('uses the same key and header as the EMR', () => {
    // frontend/src/lib/active-branch.ts - if these drift apart, the two apps
    // silently work in different branches.
    assert.equal(ACTIVE_CLINIC_BRANCH_STORAGE_KEY, 'kv-active-branch-id');
    assert.equal(ACTIVE_BRANCH_HEADER, 'x-active-branch-id');
  });

  it('opens in the saved branch while the user may still use it', () => {
    const list = [branch('a'), branch('b', true)];
    assert.equal(pickClinicBranch(list, 'a')?.id, 'a');
    // A branch they were taken off falls back to their primary one.
    assert.equal(pickClinicBranch(list, 'gone')?.id, 'b');
    assert.equal(pickClinicBranch(list, null)?.id, 'b');
    assert.equal(pickClinicBranch([branch('x'), branch('y')], null)?.id, 'x');
    assert.equal(pickClinicBranch([], 'a'), null);
  });
});

describe('the counter inside the branch', () => {
  const counters = [
    counter('c1', 'a'),
    counter('c2', 'a', true),
    counter('c3', 'b'),
  ];

  it('offers only the counters in the working branch', () => {
    assert.deepEqual(
      countersInBranch(counters, 'a').map((c) => c.id),
      ['c1', 'c2'],
    );
    assert.deepEqual(countersInBranch(counters, null), []);
  });

  it('opens at the last counter if it is in this branch, else the default', () => {
    const inA = countersInBranch(counters, 'a');
    assert.equal(pickCounter(inA, 'c1')?.id, 'c1');
    // The last counter was in another branch: not carried across.
    assert.equal(pickCounter(inA, 'c3')?.id, 'c2');
    assert.equal(pickCounter([], 'c1'), null);
  });

  it('stands in for a missing counter with the branch itself', () => {
    const none = branchWithoutCounter(branch('a'), 'Clinic');
    assert.equal(none.id, NO_COUNTER_ID);
    // Branch screens (books, GST) keep their branch.
    assert.equal(none.branchId, 'a');
    assert.equal(branchWithoutCounter(null, 'Clinic').name, 'Clinic');
  });
});

describe('the header on every API call', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    setActiveBranchHeader(null);
  });

  function captureHeaders(): { headers: Headers | null } {
    const seen: { headers: Headers | null } = { headers: null };
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      seen.headers = new Headers(init?.headers);
      return new Response(JSON.stringify({ statusCode: 200, message: 'ok', data: {} }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;
    return seen;
  }

  it('sends the working branch', async () => {
    const seen = captureHeaders();
    setActiveBranchHeader('branch-a');
    await apiGet('/pharmacy/medicines');
    assert.equal(seen.headers?.get(ACTIVE_BRANCH_HEADER), 'branch-a');
  });

  it('sends nothing before a branch is known', async () => {
    const seen = captureHeaders();
    await apiGet('/auth/me');
    assert.equal(seen.headers?.has(ACTIVE_BRANCH_HEADER), false);
  });
});
