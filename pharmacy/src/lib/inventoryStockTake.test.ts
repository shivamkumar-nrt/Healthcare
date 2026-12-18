import assert from "node:assert/strict";
import test from "node:test";

import {
  canCancelStockTake,
  countPayload,
  effectiveCount,
  lineVariance,
  parseCount,
  sheetProgress,
  stockTakeLocationName,
} from "./inventoryStockTake";
import type { StockTakeLine } from "./inventoryStockTake";

function sheetLine(patch: Partial<StockTakeLine>): StockTakeLine {
  return {
    id: "l1",
    medicineId: "m1",
    medicineName: "Item",
    batchId: "b1",
    batchNo: "B1",
    rackLocation: null,
    systemQty: 10,
    countedQty: null,
    varianceQty: 0,
    unitCost: "2.50",
    varianceValue: "0.00",
    reasonCode: null,
    notes: null,
    ...patch,
  };
}

test("a count is a whole number of zero or more", () => {
  assert.equal(parseCount(undefined), undefined);
  assert.equal(parseCount("  "), undefined);
  assert.equal(parseCount("0"), 0);
  assert.equal(parseCount(" 12 "), 12);
  assert.equal(parseCount("-1"), null);
  assert.equal(parseCount("1.5"), null);
  assert.equal(parseCount("abc"), null);
});

test("a typed count overrides the saved one; an empty box keeps it", () => {
  const saved = sheetLine({ countedQty: 8 });
  assert.equal(effectiveCount(saved), 8);
  assert.equal(effectiveCount(saved, { counted: "11" }), 11);
  assert.equal(effectiveCount(saved, { counted: "" }), 8);
  assert.equal(effectiveCount(sheetLine({})), null);
  assert.equal(lineVariance(saved, { counted: "11" }), 1);
  assert.equal(lineVariance(sheetLine({})), null);
});

test("progress counts variances, the unexplained ones and their value", () => {
  const lines = [
    sheetLine({ id: "a", systemQty: 10 }),
    sheetLine({ id: "b", systemQty: 5, countedQty: 5 }),
    sheetLine({ id: "c", systemQty: 4, countedQty: 2, reasonCode: "Breakage" }),
    sheetLine({ id: "d", systemQty: 1 }),
  ];
  const progress = sheetProgress(lines, {
    a: { counted: "7" },
    d: { counted: "x" },
  });
  assert.equal(progress.total, 4);
  assert.equal(progress.counted, 3);
  assert.equal(progress.uncounted, 1);
  assert.equal(progress.invalid, 1);
  assert.equal(progress.withVariance, 2);
  assert.equal(progress.unexplained, 1, "a is short with no reason; c has one");
  assert.equal(progress.varianceQty, -5);
  assert.equal(progress.varianceValue, -12.5);
});

test("cost fields absent: variance value is unknown, not zero, while quantities still add up", () => {
  const uncosted = (patch: Partial<StockTakeLine>): StockTakeLine => {
    const { unitCost: _unitCost, varianceValue: _varianceValue, ...rest } = sheetLine(patch);
    void _unitCost;
    void _varianceValue;
    return rest;
  };
  const lines = [
    uncosted({ id: "a", systemQty: 10, countedQty: 7 }),
    uncosted({ id: "b", systemQty: 5, countedQty: 5 }),
  ];
  const progress = sheetProgress(lines, {});
  assert.equal(progress.varianceQty, -3);
  assert.equal(progress.withVariance, 1);
  assert.equal(progress.varianceValue, undefined);
  // A sheet with no variance at all values at nothing even without costs.
  assert.equal(sheetProgress([uncosted({ id: "b", systemQty: 5, countedQty: 5 })], {}).varianceValue, 0);
  // One uncosted variance line is enough to make the total unknown.
  const mixed = sheetProgress([sheetLine({ id: "a", systemQty: 10, countedQty: 7 }), uncosted({ id: "c", systemQty: 2, countedQty: 1 })], {});
  assert.equal(mixed.varianceValue, undefined);
});

test("a reason typed now explains a variance", () => {
  const lines = [sheetLine({ id: "a", systemQty: 10, countedQty: 7 })];
  assert.equal(sheetProgress(lines, {}).unexplained, 1);
  assert.equal(sheetProgress(lines, { a: { reasonCode: "Theft" } }).unexplained, 0);
});

test("the save sends touched, validly counted lines only", () => {
  const lines = [
    sheetLine({ id: "a" }),
    sheetLine({ id: "b", countedQty: 9 }),
    sheetLine({ id: "c" }),
    sheetLine({ id: "d" }),
    sheetLine({ id: "e", countedQty: 3 }),
  ];
  const payload = countPayload(lines, {
    a: { counted: "4", reasonCode: "Damage" },
    b: { notes: "second shelf" },
    c: { counted: "bad" },
    // A reason on an uncounted line waits for the count.
    d: { reasonCode: "Other" },
  });
  assert.deepEqual(payload, [
    { lineId: "a", countedQty: 4, reasonCode: "Damage" },
    { lineId: "b", countedQty: 9, notes: "second shelf" },
  ]);
});

test("submitting resends every counted line, touched or not", () => {
  const lines = [
    sheetLine({ id: "a", countedQty: 10 }),
    sheetLine({ id: "b", countedQty: 3, reasonCode: "Sampling" }),
    sheetLine({ id: "c" }),
  ];
  assert.deepEqual(countPayload(lines, {}, { allCounted: true }), [
    { lineId: "a", countedQty: 10 },
    { lineId: "b", countedQty: 3, reasonCode: "Sampling" },
  ]);
});

test("a saved reason picked back to none is sent as null, so the API clears it", () => {
  const lines = [
    sheetLine({ id: "a", countedQty: 10, reasonCode: "Damage" }),
    sheetLine({ id: "b", countedQty: 8 }),
  ];
  assert.deepEqual(countPayload(lines, { a: { reasonCode: "" }, b: { reasonCode: "" } }), [
    { lineId: "a", countedQty: 10, reasonCode: null },
    // Nothing saved to clear: the reason is simply left out.
    { lineId: "b", countedQty: 8 },
  ]);
});

test("a sheet is named by the place the list carries, and cancels only before approval", () => {
  const base = { pharmacyId: null, warehouseId: null, departmentStoreId: null };
  assert.equal(stockTakeLocationName({ ...base, pharmacyId: "p1", pharmacyName: "Front counter" }), "Front counter");
  assert.equal(stockTakeLocationName({ ...base, warehouseId: "w1", warehouseName: null }), "Warehouse");
  assert.equal(
    stockTakeLocationName({ ...base, departmentStoreId: "d1", departmentStoreName: "OT store" }),
    "OT store",
  );
  assert.equal(stockTakeLocationName(base), "All stock");

  assert.equal(canCancelStockTake("Counting"), true);
  assert.equal(canCancelStockTake("Submitted"), true);
  assert.equal(canCancelStockTake("Approved"), false);
  assert.equal(canCancelStockTake("Cancelled"), false);
});
