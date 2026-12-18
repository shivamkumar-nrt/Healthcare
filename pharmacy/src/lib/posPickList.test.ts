import assert from "node:assert/strict";
import test from "node:test";

import { readBatchQtys, resolvePickList, stagePick, type PickLine } from "./posPickList";
import type { SellableBatch } from "./posTypes";

function batch(id: string, expiry: string, extra: Partial<SellableBatch> = {}): SellableBatch {
  return {
    id: `med-1:${id}`,
    medicineId: "med-1",
    batchId: id,
    medicineName: "Azithromycin",
    batchNumber: id.toUpperCase(),
    expiryDateIso: expiry,
    stockQuantity: 10,
    isExpired: false,
    ...extra,
  } as SellableBatch;
}

const product = (id = "med-1", batches = [batch("b1", "2026-11-30"), batch("b2", "2027-03-31")]) => ({
  medicineId: id,
  label: "Azithromycin 500mg",
  batches,
});

test("staging a product puts it on its FEFO batch with one unit", () => {
  const { list, index } = stagePick([], product());
  assert.equal(index, 0);
  assert.deepEqual([list[0].batchIndex, list[0].qty], [0, "1"]);
});

test("the same product on the same batch adds to its line", () => {
  const first = stagePick([], product()).list;
  const { list, index } = stagePick(first, product());
  assert.equal(list.length, 1);
  assert.equal(index, 0);
  assert.equal(list[0].qty, "2");
});

test("the whole tray becomes bill lines in the order it was picked", () => {
  let list = stagePick([], product("med-1")).list;
  list = stagePick(list, product("med-2", [batch("c1", "2027-01-31", { medicineId: "med-2" })])).list;
  const result = resolvePickList(list, false);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.deepEqual(result.lines.map((line) => [line.batch.batchId, line.qty]), [["b1", 1], ["c1", 1]]);
  }
});

test("a batch changed off FEFO in the tray carries the override to the bill", () => {
  const list: PickLine[] = [{ ...stagePick([], product()).list[0], batchIndex: 1 }];
  const result = resolvePickList(list, false);
  assert.equal(result.ok && result.lines[0].batch.skipsSoonerExpiring, 1);
});

test("a line past its batch's stock stops the tray and says which one", () => {
  const list: PickLine[] = [
    stagePick([], product()).list[0],
    { ...stagePick([], product("med-2", [batch("c1", "2027-01-31", { medicineId: "med-2", stockQuantity: 3, salesUnitLabel: "Tablet" })])).list[0], qty: "5" },
  ];
  const result = resolvePickList(list, false);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.index, 1);
    assert.match(result.problem, /only 3 tablets left in batch C1/);
  }
});

test("selling beyond stock lets the same line through", () => {
  const list: PickLine[] = [
    { ...stagePick([], product("med-2", [batch("c1", "2027-01-31", { medicineId: "med-2", stockQuantity: 3 })])).list[0], qty: "5" },
  ];
  assert.equal(resolvePickList(list, true).ok, true);
});

test("an empty or zero quantity is refused, not billed as one", () => {
  const line = stagePick([], product()).list[0];
  for (const qty of ["", "0", "-2"]) {
    const result = resolvePickList([{ ...line, qty }], false);
    assert.equal(result.ok, false);
  }
});

test("a product with no sellable batch cannot be added", () => {
  const line = stagePick([], product("med-3", [])).list[0];
  const result = resolvePickList([line], false);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.problem, /no batch/);
});

test("a batch and quantity chosen in the batch window are kept", () => {
  const { list } = stagePick([], product(), 1, 4);
  assert.deepEqual([list[0].batchIndex, list[0].qty], [1, "4"]);
});

test("the same product on another batch is its own line", () => {
  let list = stagePick([], product(), 0, 2).list;
  list = stagePick(list, product(), 1, 3).list;
  assert.equal(list.length, 2);
});

test("two lines on one batch must fit it together", () => {
  const b = [batch("b1", "2026-11-30", { stockQuantity: 5 })];
  const list: PickLine[] = [
    { ...stagePick([], product("med-1", b)).list[0], qty: "3" },
    { ...stagePick([], product("med-1", b)).list[0], qty: "3" },
  ];
  const result = resolvePickList(list, false);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.index, 1);
});

test("the batch window takes a quantity from each batch it is typed against", () => {
  const batches = [batch("b1", "2026-11-30"), batch("b2", "2027-03-31"), batch("b3", "2027-06-30")];
  const result = readBatchQtys(batches, ["8", "", "2"], false);
  assert.deepEqual(result, { ok: true, entries: [{ batchIndex: 0, qty: 8 }, { batchIndex: 2, qty: 2 }] });
});

test("the batch window refuses a quantity a batch cannot cover, and says which batch", () => {
  const batches = [batch("b1", "2026-11-30", { stockQuantity: 3, salesUnitLabel: "Capsule" })];
  const result = readBatchQtys(batches, ["5"], false);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.problem, /Only 3 capsules left in batch B1/);
});

test("the batch window needs at least one quantity, and no fractions", () => {
  const batches = [batch("b1", "2026-11-30"), batch("b2", "2027-03-31")];
  assert.equal(readBatchQtys(batches, ["", "0"], false).ok, false);
  assert.equal(readBatchQtys(batches, ["1.5", ""], false).ok, false);
});
