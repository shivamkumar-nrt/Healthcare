import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  batchPriceError,
  batchPricePayload,
  batchPriceRows,
  changeBatchPrice,
  isBatchPriceChanged,
} from './batchPrices';
import type { MedicineBatch } from './pharmacyApi';

const batch = (overrides: Partial<MedicineBatch> = {}): MedicineBatch =>
  ({
    id: 'b-1',
    medicineId: 'm-1',
    batchNo: 'B24A017',
    expiryDate: '2027-03-31',
    stockQty: 60,
    isExpired: false,
    // Per tablet; a strip holds 10.
    mrp: 5.5,
    sellingPrice: 5.5,
    purchasePrice: 4,
    ...overrides,
  }) as MedicineBatch;

describe('batch price rows', () => {
  it('shows per-strip prices for batches still in stock, soonest expiry first', () => {
    const rows = batchPriceRows(
      [
        batch({ id: 'late', expiryDate: '2028-01-31' }),
        batch({ id: 'empty', stockQty: 0 }),
        batch({ id: 'soon', expiryDate: '2026-12-31' }),
      ],
      10,
      { showCost: true },
    );
    assert.deepEqual(
      rows.map((row) => row.batchId),
      ['soon', 'late'],
    );
    assert.equal(rows[0].mrp, '55.00');
    assert.equal(rows[0].selling, '55.00');
    assert.equal(rows[0].cost, '40.00');
  });

  it('leaves the cost out for someone who may not see costs', () => {
    const [row] = batchPriceRows([batch()], 10, { showCost: false });
    assert.equal(row.cost, '');
    const changed = changeBatchPrice(row, 'mrp', '60');
    assert.deepEqual(batchPricePayload(changed, 10), { mrp: 6, sellingPrice: 6 });
  });
});

describe('changing a batch price', () => {
  const [row] = batchPriceRows([batch()], 10, { showCost: true });

  it('is unchanged until a figure differs', () => {
    assert.equal(isBatchPriceChanged(row), false);
    assert.equal(isBatchPriceChanged(changeBatchPrice(row, 'mrp', '55')), false);
    assert.equal(isBatchPriceChanged(changeBatchPrice(row, 'mrp', '58')), true);
  });

  it('moves the selling price with the MRP while they were the same', () => {
    assert.equal(changeBatchPrice(row, 'mrp', '58').selling, '58');
    const discounted = changeBatchPrice(row, 'selling', '50');
    assert.equal(changeBatchPrice(discounted, 'mrp', '58').selling, '50');
  });

  it('refuses a selling price above the MRP, or a cost above it', () => {
    assert.equal(
      batchPriceError(changeBatchPrice(row, 'selling', '56')),
      'Selling price cannot be above the MRP.',
    );
    assert.equal(
      batchPriceError(changeBatchPrice(row, 'cost', '70')),
      'Costs more than its MRP — check both figures.',
    );
    assert.equal(batchPriceError(changeBatchPrice(row, 'mrp', '')), 'Enter the MRP printed on this batch.');
    assert.equal(batchPriceError(changeBatchPrice(row, 'mrp', '58')), null);
  });

  it('sends per-tablet prices', () => {
    const changed = changeBatchPrice(changeBatchPrice(row, 'mrp', '58'), 'cost', '42');
    assert.deepEqual(batchPricePayload(changed, 10), { mrp: 5.8, sellingPrice: 5.8, purchasePrice: 4.2 });
  });
});
