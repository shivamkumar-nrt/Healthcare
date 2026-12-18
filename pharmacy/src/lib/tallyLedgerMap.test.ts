import assert from 'node:assert/strict';
import test from 'node:test';

import { TALLY_LEDGER_FIELDS } from './tallyLedgerMap';
import type { TallyLedgerMap } from './pharmacyApi';

/**
 * Every key of the map, as the backend's DEFAULT_TALLY_LEDGER_MAP has it.
 * Typed as the full map, so `npm run typecheck` fails here the day a key is
 * added to the type and not to this sample — and the test below then fails
 * until the screen lists it too.
 */
const SAMPLE: TallyLedgerMap = {
  salesByRate: { '5': 'Sales – Pharmacy @5%' },
  purchaseLedger: 'Purchase – Pharmacy',
  outputCgst: 'Output CGST',
  outputSgst: 'Output SGST',
  outputIgst: 'Output IGST',
  inputCgst: 'Input CGST',
  inputSgst: 'Input SGST',
  inputIgst: 'Input IGST',
  outputCess: 'Output Cess',
  inputCess: 'Input Cess',
  roundOff: 'Round Off',
  discountLedger: 'Discount Allowed',
  deliveryIncomeLedger: 'Delivery Charges',
  cashLedger: 'Cash-in-hand',
  cardLedger: 'Bank – Card Settlement',
  upiLedger: 'Bank – UPI',
  gatewayLedger: 'Payment Gateway',
  patientAdvanceLedger: 'Advance from Patients',
  writeOffLedger: 'Stock Written Off',
  sundryCreditorsGroup: 'Sundry Creditors',
  sundryDebtorsGroup: 'Sundry Debtors',
  defaultSalesLedger: 'Sales – Pharmacy',
};

test('the map editor lists every ledger key but the per-rate sales ledgers', () => {
  const listed = TALLY_LEDGER_FIELDS.map((field) => field.key).sort();
  const expected = Object.keys(SAMPLE)
    .filter((key) => key !== 'salesByRate')
    .sort();
  assert.deepEqual(listed, expected);
});

test('lists the delivery and cess ledgers the export posts to', () => {
  const keys = new Set(TALLY_LEDGER_FIELDS.map((field) => field.key));
  for (const key of ['deliveryIncomeLedger', 'outputCess', 'inputCess'] as const) {
    assert.ok(keys.has(key), `${key} is missing from the editor`);
  }
});

test('no key is listed twice', () => {
  const keys = TALLY_LEDGER_FIELDS.map((field) => field.key);
  assert.equal(new Set(keys).size, keys.length);
});
