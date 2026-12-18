import assert from "node:assert/strict";
import test from "node:test";

import { hasBatchesInView, itemStockLine } from "./itemStock";

/**
 * A newly created item has to be findable.
 *
 * The batch view lists only batches with stock at the selected counter, so two
 * ordinary new items never appear there: one created with no opening quantity,
 * and one whose opening stock was received into the warehouse. Both cases were
 * seen on 17 Sep ("RRR", "Paracetamol 250mg"); the item list shows them with a
 * note saying why.
 */

const figures = (stockQty: number, warehouse: number, counters: number) => ({
  stockQty,
  totalStockQty: warehouse + counters,
  warehouseStockQty: warehouse,
  pharmacyStockQty: counters,
});

test("an item created with no opening quantity says so", () => {
  const line = itemStockLine(figures(0, 0, 0), true);
  assert.equal(line.note, "No stock received yet");
  assert.equal(hasBatchesInView(line), false);
});

test("an item whose stock sits in the warehouse says where, and how to get it here", () => {
  const line = itemStockLine(figures(0, 505, 0), true);
  assert.equal(line.here, 0);
  assert.equal(line.total, 505);
  assert.equal(line.note, "In the godown — request it through Internal Supply");
  assert.equal(hasBatchesInView(line), false);
});

test("stock at another counter is named as that, not as the warehouse", () => {
  const line = itemStockLine(figures(0, 0, 12), true);
  assert.equal(line.note, "Only at other counters");
});

test("an item on this counter's shelf needs no note and has batches to open", () => {
  const line = itemStockLine(figures(53, 108, 71), true);
  assert.equal(line.here, 53);
  assert.equal(line.total, 179);
  assert.equal(line.note, null);
  assert.equal(hasBatchesInView(line), true);
});

test("with no counter selected, the whole clinic's stock is what counts", () => {
  const stocked = itemStockLine(figures(0, 505, 0), false);
  assert.equal(stocked.here, null);
  assert.equal(stocked.note, null);
  assert.equal(hasBatchesInView(stocked), true);
  assert.equal(itemStockLine(figures(0, 0, 0), false).note, "No stock received yet");
});

test("the line carries the loose unit its figures count", () => {
  assert.equal(itemStockLine({ ...figures(5, 0, 5), salesUnitLabel: "Tablet" }, true).unit, "Tablet");
  assert.equal(itemStockLine(figures(5, 0, 5), true).unit, null);
});
