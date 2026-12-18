import assert from 'node:assert/strict';
import test from 'node:test';

import {
  codAgeLabel,
  codRemittancePayload,
  codRemittanceProblems,
  codRemittanceStatusTone,
  codRemittanceTotals,
  emptyCodRemittanceDraft,
  enteredAmount,
  type CodRemittanceDraft,
} from './codRemittance';
import type { CodOutstandingRow } from './api/shippingApi';

const TODAY = '2026-09-24';

function row(overrides: Partial<CodOutstandingRow> = {}): CodOutstandingRow {
  return {
    deliveryId: 'd1',
    code: 'DLV-1',
    awbNumber: 'AWB1',
    branchId: null,
    saleId: 's1',
    invoiceNumber: 'INV/1',
    recipientName: 'A',
    deliveredAt: '2026-09-20T10:00:00Z',
    codAmount: 500,
    saleDue: 500,
    remittable: 500,
    ageDays: 4,
    ...overrides,
  };
}

const rows = [row(), row({ deliveryId: 'd2', code: 'DLV-2', codAmount: 200, saleDue: 150, remittable: 150 })];

function draft(overrides: Partial<CodRemittanceDraft> = {}): CodRemittanceDraft {
  return {
    ...emptyCodRemittanceDraft(TODAY),
    remittanceRef: 'UTR123',
    selected: { d1: true, d2: true },
    ...overrides,
  };
}

test('a blank amount means the parcel’s full remittable amount', () => {
  assert.equal(enteredAmount(draft(), rows[0]), 500);
  assert.equal(enteredAmount(draft({ amounts: { d1: '470.5' } }), rows[0]), 470.5);
  assert.equal(enteredAmount(draft({ amounts: { d1: '4.567' } }), rows[0]), null);
  assert.equal(enteredAmount(draft({ amounts: { d1: '-1' } }), rows[0]), null);
});

test('totals count only the ticked parcels, and the shortfall against their COD', () => {
  assert.deepEqual(codRemittanceTotals(draft({ amounts: { d1: '470' } }), rows), {
    parcels: 2,
    codTotal: 700,
    remitted: 620,
    shortfall: 80,
  });
  assert.deepEqual(codRemittanceTotals(draft({ selected: { d2: true } }), rows), {
    parcels: 1,
    codTotal: 200,
    remitted: 150,
    shortfall: 50,
  });
});

test('a clean entry has no problems', () => {
  assert.deepEqual(codRemittanceProblems(draft(), rows, TODAY), {});
});

test('every problem is reported at once', () => {
  const problems = codRemittanceProblems(
    draft({ remittanceRef: 'U', remittedOn: '2026-09-30', amounts: { d1: 'abc', d2: '160' } }),
    rows,
    TODAY,
  );
  assert.deepEqual(Object.keys(problems).sort(), ['d1', 'd2', 'remittanceRef', 'remittedOn']);
  assert.match(problems.d2, /all the bill still owes/);
  assert.match(problems.remittedOn, /future/);
});

test('nothing ticked, or nothing paid, is refused', () => {
  assert.ok(codRemittanceProblems(draft({ selected: {} }), rows, TODAY).lines);
  assert.match(
    codRemittanceProblems(draft({ amounts: { d1: '0', d2: '0' } }), rows, TODAY).lines ?? '',
    /Nothing was remitted/,
  );
});

test('the payload carries only the ticked parcels, trimmed', () => {
  assert.deepEqual(
    codRemittancePayload('c1', draft({ remittanceRef: ' UTR9 ', selected: { d1: true }, amounts: { d1: '470' } }), rows),
    {
      courierId: 'c1',
      remittanceRef: 'UTR9',
      remittedOn: TODAY,
      mode: 'NEFT',
      notes: undefined,
      lines: [{ deliveryId: 'd1', amountRemitted: 470 }],
    },
  );
});

test('labels and tones', () => {
  assert.equal(codAgeLabel(0), 'today');
  assert.equal(codAgeLabel(1), '1 day');
  assert.equal(codAgeLabel(9), '9 days');
  assert.match(codRemittanceStatusTone('Settled'), /success/);
  assert.match(codRemittanceStatusTone('Short'), /warning/);
});
