import assert from "node:assert/strict";
import test from "node:test";

import {
  lineUnitsPerPack,
  mrpSafeUnitPrice,
  packStep,
  prescriberMissingMessage,
  priceLine,
  qtyFromParts,
  splitQty,
  wholePackQty,
  type SellableBatch,
} from "./posTypes";

/**
 * The counter preview must never show a line above its MRP, matching the
 * server's `resolveMrpSafePricing`.
 */

const batch = (overrides: Partial<SellableBatch> = {}): SellableBatch => ({
  id: "m:b",
  medicineId: "m",
  batchId: "b",
  medicineName: "Dolo 650",
  medicineCode: "M1",
  saltComposition: "",
  manufacturer: "",
  batchNumber: "B1",
  expiryDate: "03/28",
  expiryDateIso: "2028-03-31",
  daysToExpiry: 500,
  isExpired: false,
  rackLocation: "",
  stockQuantity: 48,
  mrp: 30,
  sellingPrice: 3,
  unitMrp: 3,
  taxInclusive: false,
  ptr: null,
  gstPercent: 12,
  scheduleCategory: "General",
  prescriptionRequired: false,
  packingLabel: "1x10",
  salesUnitLabel: "Tablet",
  hsnCode: "3004",
  maxSafeDiscount: null,
  ...overrides,
});

test("a line whose price plus GST would cross MRP is shown at MRP", () => {
  // 20 tablets at Rs3 + 12% showed Rs67.20 against a Rs60 MRP total.
  const line = priceLine(batch(), 20, 0);
  assert.equal(line.unitPrice, 3);
  assert.ok(line.netAmount <= 60 + 1e-9);
  assert.equal(Math.round(line.taxableValue * 100) / 100, 53.57);
});

test("an exclusive price that stays within MRP still has GST added", () => {
  const line = priceLine(batch({ sellingPrice: 22, unitMrp: 25 }), 1, 0);
  assert.equal(line.taxableValue, 22);
  assert.equal(Math.round(line.netAmount * 100) / 100, 24.64);
});

test("the cap reads the item's per-unit MRP, not a per-pack batch MRP", () => {
  // Batch mrp 30 is per strip; the item's 3 is per tablet.
  assert.equal(mrpSafeUnitPrice(batch()).cappedAtMrp, true);
});

test("an item marked inclusive keeps its price with the tax inside", () => {
  const pricing = mrpSafeUnitPrice(batch({ sellingPrice: 112, unitMrp: 150, taxInclusive: true }));
  assert.deepEqual(pricing, { unitPrice: 112, priceIncludesGst: true, cappedAtMrp: false });
});

test("an inclusive price above MRP is cut to MRP", () => {
  const pricing = mrpSafeUnitPrice(batch({ sellingPrice: 200, unitMrp: 180 }), true);
  assert.deepEqual(pricing, { unitPrice: 180, priceIncludesGst: true, cappedAtMrp: true });
});

test("an item not sold loose steps and rounds in whole packs", () => {
  const bottle = { wholePack: 100 };
  assert.equal(packStep(bottle), 100);
  assert.equal(wholePackQty(bottle, 30), 100);
  assert.equal(wholePackQty(bottle, 100), 100);
  assert.equal(wholePackQty(bottle, 150), 200);
  // Loose items move a unit at a time and keep what was typed.
  assert.equal(packStep({}), 1);
  assert.equal(wholePackQty({ wholePack: 1 }, 7), 7);
});

test("a quantity reads as strips and loose tablets, and back", () => {
  assert.deepEqual(splitQty(25, 10), { packs: 2, loose: 5 });
  assert.deepEqual(splitQty(10, 10), { packs: 1, loose: 0 });
  assert.deepEqual(splitQty(7, 10), { packs: 0, loose: 7 });
  assert.deepEqual(splitQty(7, 1), { packs: 0, loose: 7 });
  assert.equal(qtyFromParts("2", "5", 10), 25);
  assert.equal(qtyFromParts("", "3", 10), 3);
  assert.equal(qtyFromParts("1", "", 15), 15);
  assert.equal(qtyFromParts("-2", "abc", 10), 0);
});

test("a line's pack size: its strip, its whole pack, or none", () => {
  assert.equal(lineUnitsPerPack({ unitsPerPack: 10 }), 10);
  assert.equal(lineUnitsPerPack({ wholePack: 100 }), 100);
  assert.equal(lineUnitsPerPack({}), 1);
});

test("a prescription-only line needs a doctor or a linked prescription before payment", () => {
  const rx = { batch: { medicineName: "Telma 40 Tablet", rxOnly: true } };
  const otc = { batch: { medicineName: "ORS", rxOnly: false } };
  assert.equal(
    prescriberMissingMessage([rx, otc, rx], false),
    "Telma 40 Tablet is sold only on a prescription. Pick the prescribing doctor.",
  );
  assert.equal(prescriberMissingMessage([rx], true), null);
  assert.equal(prescriberMissingMessage([otc], false), null);
});
