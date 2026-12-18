import assert from 'node:assert/strict';
import test from 'node:test';

import { supplyApi } from './supplyApi';

/**
 * The supply endpoints whitelist their bodies and queries; a field they do not
 * declare is a 400. These pin the exact paths and shapes the server takes.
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

test('requisitions are listed with only the filters given', async (t) => {
  const { calls, fetchStub } = recordingFetch([]);
  t.mock.method(globalThis, 'fetch', fetchStub);
  await supplyApi.listRequisitions({ status: 'Submitted', sourceWarehouseId: 'wh-1' });
  assert.equal(calls[0].path, '/pharmacy/supply/requisitions?status=Submitted&sourceWarehouseId=wh-1');
});

test('a requisition is raised for a pharmacy with its lines', async (t) => {
  const { calls, fetchStub } = recordingFetch({ id: 'r1' });
  t.mock.method(globalThis, 'fetch', fetchStub);
  await supplyApi.createRequisition({
    pharmacyId: 'p1',
    submit: true,
    items: [{ medicineId: 'm1', requestedQty: 10 }],
  });
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].path, '/pharmacy/supply/requisitions');
  assert.deepEqual(JSON.parse(calls[0].body ?? '{}'), {
    pharmacyId: 'p1',
    submit: true,
    items: [{ medicineId: 'm1', requestedQty: 10 }],
  });
});

test('submit and approve send a JSON body, never an empty one', async (t) => {
  const { calls, fetchStub } = recordingFetch({ id: 'r1' });
  t.mock.method(globalThis, 'fetch', fetchStub);
  await supplyApi.submitRequisition('r1');
  await supplyApi.approveRequisition('r1', [{ itemId: 'i1', approvedQty: 4 }]);
  assert.equal(calls[0].path, '/pharmacy/supply/requisitions/r1/submit');
  assert.equal(calls[0].body, '{}');
  assert.equal(calls[1].path, '/pharmacy/supply/requisitions/r1/approve');
  assert.deepEqual(JSON.parse(calls[1].body ?? '{}'), { items: [{ itemId: 'i1', approvedQty: 4 }] });
});

test('a dispatch against a requisition sends only the requisition', async (t) => {
  const { calls, fetchStub } = recordingFetch({ id: 'd1' });
  t.mock.method(globalThis, 'fetch', fetchStub);
  await supplyApi.dispatch({ requisitionId: 'r1' });
  assert.equal(calls[0].path, '/pharmacy/supply/dispatch-notes');
  assert.deepEqual(JSON.parse(calls[0].body ?? '{}'), { requisitionId: 'r1' });
});

test('receiving names short lines with their note', async (t) => {
  const { calls, fetchStub } = recordingFetch({ id: 'd1' });
  t.mock.method(globalThis, 'fetch', fetchStub);
  await supplyApi.receive('d1', [{ itemId: 'i1', receivedQty: 8, discrepancyNote: 'crushed' }]);
  assert.equal(calls[0].path, '/pharmacy/supply/dispatch-notes/d1/receive');
  assert.deepEqual(JSON.parse(calls[0].body ?? '{}'), {
    items: [{ itemId: 'i1', receivedQty: 8, discrepancyNote: 'crushed' }],
  });
});

test('the dashboard is asked for one godown or one hub', async (t) => {
  const { calls, fetchStub } = recordingFetch({});
  t.mock.method(globalThis, 'fetch', fetchStub);
  await supplyApi.dashboard({ type: 'warehouse', id: 'wh-1', name: 'Central', branchId: null });
  await supplyApi.dashboard({ type: 'pharmacy', id: 'p-1', name: 'OPD', branchId: 'b1' });
  assert.equal(calls[0].path, '/pharmacy/supply/dashboard?warehouseId=wh-1');
  assert.equal(calls[1].path, '/pharmacy/supply/dashboard?pharmacyId=p-1');
});

test('godown staff are replaced as a whole list', async (t) => {
  const { calls, fetchStub } = recordingFetch([]);
  t.mock.method(globalThis, 'fetch', fetchStub);
  await supplyApi.setStaff('wh-1', ['u1', 'u2']);
  assert.equal(calls[0].method, 'PUT');
  assert.equal(calls[0].path, '/pharmacy/supply/warehouses/wh-1/staff');
  assert.deepEqual(JSON.parse(calls[0].body ?? '{}'), { userIds: ['u1', 'u2'] });
});
