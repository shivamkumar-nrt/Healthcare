import assert from 'node:assert/strict';
import test from 'node:test';

import { placementsApi } from './placementsApi';

/**
 * The shelves endpoints whitelist their parameters; an unknown one is a 400,
 * which would show as an error on a dialog that did nothing wrong.
 */

function recordingFetch(data: unknown) {
  const calls: Array<{ path: string; method: string; body: string | null }> = [];
  const fetchStub = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input), 'http://counter.test');
    calls.push({
      path: url.pathname.replace(/^.*\/api\/v1/, '') + url.search,
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? init.body : null,
    });
    return new Response(JSON.stringify({ statusCode: 200, message: 'ok', data }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { calls, fetchStub };
}

const empty = { medicineId: 'm1', branchId: 'b1', placements: [], legacyStorageLocationId: null };

test("an item's shelves are read for one branch", async (t) => {
  const { calls, fetchStub } = recordingFetch(empty);
  t.mock.method(globalThis, 'fetch', fetchStub);
  const result = await placementsApi.list('m1', 'b1');
  assert.equal(calls[0].path, '/pharmacy/medicines/m1/placements?branchId=b1');
  assert.deepEqual(result, empty);
});

test('saving the shelves is a PUT of the branch and its locations', async (t) => {
  const { calls, fetchStub } = recordingFetch(empty);
  t.mock.method(globalThis, 'fetch', fetchStub);
  await placementsApi.replace('m1', {
    branchId: 'b1',
    locations: [
      { storageLocationId: 's1', isPrimary: true },
      { storageLocationId: 's2', isPrimary: false },
    ],
  });
  assert.equal(calls[0].method, 'PUT');
  assert.equal(calls[0].path, '/pharmacy/medicines/m1/placements');
  assert.deepEqual(JSON.parse(calls[0].body ?? '{}'), {
    branchId: 'b1',
    locations: [
      { storageLocationId: 's1', isPrimary: true },
      { storageLocationId: 's2', isPrimary: false },
    ],
  });
});
