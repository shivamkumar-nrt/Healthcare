import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  buildOpeningBalanceAdjustment,
  defaultOpeningBalanceLocation,
  openingBalanceScope,
  type OpeningBalanceLocation,
} from "./opening-balance.helpers.ts";

const warehouse: OpeningBalanceLocation = {
  id: "wh-1",
  name: "Main Store",
  kind: "warehouse",
};
const pharmacy: OpeningBalanceLocation = {
  id: "ph-1",
  name: "OPD Counter",
  kind: "pharmacy",
};

const correction = {
  batchId: "batch-1",
  batchNo: "GLT26C104",
  recordedQty: 48,
  countedQty: 46,
  reason: "damaged",
  location: pharmacy,
};

describe("opening balance corrections", () => {
  test("a shortfall posts as a decrease, not as an increase", () => {
    const payload = buildOpeningBalanceAdjustment(correction);
    assert.equal(payload.direction, "decrease");
    assert.equal(payload.quantity, 2);
  });

  test("a surplus posts as an increase", () => {
    const payload = buildOpeningBalanceAdjustment({
      ...correction,
      countedQty: 51,
    });
    assert.equal(payload.direction, "increase");
    assert.equal(payload.quantity, 3);
  });

  test("stays an Adjustment in both directions so a recount is not read as consumption", () => {
    // `Stock Out` would land the correction in the outward-movement report and
    // raise the item's demand velocity. A recount is not a sale.
    for (const countedQty of [46, 51]) {
      const payload = buildOpeningBalanceAdjustment({
        ...correction,
        countedQty,
      });
      assert.equal(payload.type, "Adjustment");
    }
  });

  test("names the batch being corrected", () => {
    const payload = buildOpeningBalanceAdjustment(correction);
    assert.equal(payload.batchId, "batch-1");
    assert.equal(payload.referenceCode, "GLT26C104");
  });

  test("sends the pharmacy the count was taken at", () => {
    const payload = buildOpeningBalanceAdjustment(correction);
    assert.equal(payload.pharmacyId, "ph-1");
    assert.equal(payload.warehouseId, undefined);
  });

  test("sends a warehouse as a warehouse, never as a pharmacy", () => {
    const payload = buildOpeningBalanceAdjustment({
      ...correction,
      location: warehouse,
    });
    assert.equal(payload.warehouseId, "wh-1");
    assert.equal(payload.pharmacyId, undefined);
  });

  test("sends neither id in single-location mode", () => {
    const payload = buildOpeningBalanceAdjustment({
      ...correction,
      location: null,
    });
    assert.equal("warehouseId" in payload, false);
    assert.equal("pharmacyId" in payload, false);
  });

  test("records both figures in the note, so the entry explains itself", () => {
    const payload = buildOpeningBalanceAdjustment(correction);
    assert.match(payload.notes, /recorded 48/);
    assert.match(payload.notes, /counted 46/);
    assert.match(payload.reason, /^Opening balance correction: damaged$/);
  });

  test("refuses a correction that changes nothing", () => {
    assert.throws(
      () => buildOpeningBalanceAdjustment({ ...correction, countedQty: 48 }),
      /has to change the figure/,
    );
  });

  test("the register is read through the same location the correction posts to", () => {
    assert.deepEqual(openingBalanceScope(pharmacy), { pharmacyId: "ph-1" });
    assert.deepEqual(openingBalanceScope(warehouse), { warehouseId: "wh-1" });
    assert.deepEqual(openingBalanceScope(null), {});
  });

  test("defaults to the clinic's default pharmacy over its default warehouse", () => {
    const picked = defaultOpeningBalanceLocation([warehouse, pharmacy], {
      pharmacyId: "ph-1",
      warehouseId: "wh-1",
    });
    assert.equal(picked?.id, "ph-1");
  });

  test("falls back to the default warehouse when no pharmacy is marked default", () => {
    const picked = defaultOpeningBalanceLocation([warehouse, pharmacy], {
      warehouseId: "wh-1",
    });
    assert.equal(picked?.id, "wh-1");
  });

  test("returns null when there is nothing to pick", () => {
    assert.equal(defaultOpeningBalanceLocation([]), null);
  });
});
