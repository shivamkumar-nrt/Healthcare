import assert from "node:assert/strict";
import test from "node:test";

import {
  closingStockCsv,
  groupClosingStockByItem,
  valuationCsv,
  widestBasis,
} from "./inventoryStockValuation";
import type { ClosingStockRow, ValuedItem } from "./inventoryStockValuation";

function line(patch: Partial<ClosingStockRow>): ClosingStockRow {
  return {
    medicineId: "m1",
    medicineName: "Item",
    medicineCode: "MED-1",
    category: null,
    batchId: "b1",
    stockQty: 0,
    unitCost: 2,
    stockValue: 0,
    ...patch,
  };
}

test("closing stock folds batches into one line per item, largest value first", () => {
  const items = groupClosingStockByItem([
    line({ medicineId: "m1", medicineName: "Alpha", batchId: "b1", stockQty: 10, stockValue: 20 }),
    line({ medicineId: "m1", medicineName: "Alpha", batchId: "b2", stockQty: 5, stockValue: 10 }),
    line({ medicineId: "m2", medicineName: "Beta", batchId: "b3", stockQty: 100, stockValue: 300, unitCost: 3 }),
    // Rewound to nothing: not a line on a closing statement.
    line({ medicineId: "m3", medicineName: "Gamma", stockQty: 0 }),
  ]);
  assert.deepEqual(
    items.map((item) => [item.medicineName, item.batchCount, item.stockQty, item.stockValue]),
    [
      ["Beta", 1, 100, 300],
      ["Alpha", 2, 15, 30],
    ],
  );
});

test("a balance rewound below zero is kept, so somebody sees it", () => {
  const items = groupClosingStockByItem([line({ stockQty: -4, stockValue: -8 })]);
  assert.equal(items.length, 1);
  assert.equal(items[0].stockQty, -4);
});

test("widest basis names the one furthest from batch actual", () => {
  assert.equal(
    widestBasis({ BatchActual: 100, WeightedAverage: 101, Fifo: 97, Replacement: 112 }),
    "Replacement",
  );
  assert.equal(widestBasis({ BatchActual: 5, WeightedAverage: 5, Fifo: 5, Replacement: 5 }), null);
  assert.equal(widestBasis(null), null);
});

test("valuation CSV carries all four bases in order", () => {
  const row: ValuedItem = {
    medicineId: "m1",
    medicineName: "Alpha",
    medicineCode: "MED-1",
    category: "Tablet",
    stockQty: 10,
    values: { BatchActual: 20, WeightedAverage: 21, Fifo: 22, Replacement: 23 },
    weightedAverageUnitCost: 2.1,
    hasUncostedStock: true,
  };
  const [header, body] = valuationCsv([row]).split("\r\n");
  assert.equal(
    header,
    "Item,Code,Category,Qty,Weighted avg unit cost,Batch actual,Weighted average,FIFO,Replacement,Uncosted stock",
  );
  assert.equal(body, "Alpha,MED-1,Tablet,10,2.1,20,21,22,23,Yes");
});

test("closing stock CSV leaves values out without the costs permission", () => {
  const items = groupClosingStockByItem([line({ stockQty: 3, stockValue: 6 })]);
  assert.doesNotMatch(closingStockCsv(items, { includeCosts: false }), /Value|,6/);
  assert.match(closingStockCsv(items, { includeCosts: true }), /Unit cost,Value\r\nItem,MED-1,,1,,3,2,6/);
});

test("closing stock keeps each item's printed batch numbers, once each", () => {
  const items = groupClosingStockByItem([
    line({ batchId: "b1", batchNumber: "AB123", stockQty: 2, stockValue: 4 }),
    line({ batchId: "b2", batchNumber: " CD9 ", stockQty: 1, stockValue: 2 }),
    line({ batchId: "b3", batchNumber: "AB123", stockQty: 1, stockValue: 2 }),
    line({ batchId: null, batchNumber: null, stockQty: 1, stockValue: 2 }),
  ]);
  assert.deepEqual(items[0].batchNumbers, ["AB123", "CD9"]);
  assert.equal(items[0].batchCount, 4);
  assert.equal(closingStockCsv(items, { includeCosts: false }).split("\r\n")[1], "Item,MED-1,,4,AB123 / CD9,5");
});

/** A row as the API sends it to a caller without costs:read: the keys are gone. */
function uncosted(patch: Partial<ClosingStockRow>): ClosingStockRow {
  const { unitCost: _unitCost, stockValue: _stockValue, ...rest } = line(patch);
  void _unitCost;
  void _stockValue;
  return rest;
}

test("cost fields absent: closing stock value is unknown, not zero, and the order falls back to qty", () => {
  const items = groupClosingStockByItem([
    uncosted({ medicineId: "m1", medicineName: "Alpha", batchId: "b1", stockQty: 10 }),
    uncosted({ medicineId: "m1", medicineName: "Alpha", batchId: "b2", stockQty: 5 }),
    uncosted({ medicineId: "m2", medicineName: "Beta", batchId: "b3", stockQty: 100 }),
  ]);
  assert.deepEqual(
    items.map((item) => [item.medicineName, item.batchCount, item.stockQty, item.stockValue, item.unitCost]),
    [
      ["Beta", 1, 100, undefined, undefined],
      ["Alpha", 2, 15, undefined, undefined],
    ],
  );
  // One uncosted batch makes the item's value unknown rather than understated.
  const mixed = groupClosingStockByItem([line({ stockQty: 1, stockValue: 2 }), uncosted({ batchId: "b2", stockQty: 1 })]);
  assert.equal(mixed[0].stockValue, undefined);
});

test("cost fields absent: closing stock CSV never prints NaN or a made-up zero", () => {
  const items = groupClosingStockByItem([uncosted({ stockQty: 3 })]);
  assert.equal(closingStockCsv(items, { includeCosts: false }).split("\r\n")[1], "Item,MED-1,,1,,3");
  const withCosts = closingStockCsv(items, { includeCosts: true });
  assert.equal(withCosts.split("\r\n")[1], "Item,MED-1,,1,,3,,");
  assert.doesNotMatch(withCosts, /NaN|undefined/);
});
