import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildCounterResults,
  matchesMedicineQuery,
  mergeMedicines,
} from "./pharmacy-counter-search.ts";
import type { PharmacyMedicine } from "@/services/pharmacy.service";

const medicine = (overrides: Partial<PharmacyMedicine>): PharmacyMedicine =>
  ({
    id: "m-1",
    code: "MED-001",
    name: "Acnestar Gel",
    genericName: "Clindamycin",
    category: "Gel",
    manufacturer: "Mankind",
    batchNo: "B-101",
    hsnCode: "3004",
    schedule: "H",
    composition: "Clindamycin 1% + Nicotinamide 4%",
    strength: "1%",
    packSize: "15 g",
    purchaseUnitLabel: "Box",
    salesUnitLabel: "Tube",
    unitsPerPurchaseUnit: 10,
    mrp: 180,
    purchasePrice: 120,
    sellingPrice: 180,
    gstPercent: 5,
    stockQty: 12,
    totalStockQty: 12,
    warehouseStockQty: 0,
    pharmacyStockQty: 12,
    minStockLevel: 5,
    maxStockLevel: 50,
    reorderLevel: 10,
    expiryDate: "2027-01-31",
    mfgDate: "2025-01-31",
    rackLocation: "DW1-R3-S2",
    supplierId: "s-1",
    supplierName: "Dwarka Distributors",
    status: "In Stock",
    isActive: true,
    createdDate: "2026-01-01",
    lastRestocked: "2026-08-01",
    barcode: "8901234567890",
    prescriptionRequired: true,
    storageCondition: "Below 25C",
    sideEffects: "",
    contraindications: "",
    ...overrides,
  }) as PharmacyMedicine;

describe("matchesMedicineQuery", () => {
  it("matches on brand name", () => {
    assert.equal(matchesMedicineQuery(medicine({}), "acnestar"), true);
  });

  // §14.1 names all three explicitly, and the short-code and salt were both
  // unsearchable before.
  it("matches on short-code", () => {
    assert.equal(matchesMedicineQuery(medicine({}), "med-001"), true);
  });

  it("matches on salt composition, not just the generic name", () => {
    assert.equal(matchesMedicineQuery(medicine({}), "nicotinamide"), true);
  });

  it("matches on barcode, batch and manufacturer", () => {
    assert.equal(matchesMedicineQuery(medicine({}), "8901234567890"), true);
    assert.equal(matchesMedicineQuery(medicine({}), "b-101"), true);
    assert.equal(matchesMedicineQuery(medicine({}), "mankind"), true);
  });

  it("ignores case and surrounding space", () => {
    assert.equal(matchesMedicineQuery(medicine({}), "  ACNEstar  "), true);
  });

  it("does not match something absent from every field", () => {
    assert.equal(matchesMedicineQuery(medicine({}), "isotretinoin"), false);
  });

  it("treats an empty query as matching everything", () => {
    assert.equal(matchesMedicineQuery(medicine({}), "   "), true);
  });
});

describe("mergeMedicines", () => {
  it("appends rows the counter had not seen", () => {
    const merged = mergeMedicines(
      [medicine({ id: "a" })],
      [medicine({ id: "b" })],
    );
    assert.deepEqual(
      merged.map((item) => item.id),
      ["a", "b"],
    );
  });

  // A stale quantity at a till is worse than a missing one.
  it("lets the fresher row win on stock", () => {
    const merged = mergeMedicines(
      [medicine({ id: "a", stockQty: 12 })],
      [medicine({ id: "a", stockQty: 3 })],
    );
    assert.equal(merged.length, 1);
    assert.equal(merged[0].stockQty, 3);
  });

  // The pharmacist is looking at this list; it must not reshuffle under them.
  it("keeps existing rows in position", () => {
    const merged = mergeMedicines(
      [medicine({ id: "a" }), medicine({ id: "b" })],
      [medicine({ id: "b" }), medicine({ id: "c" })],
    );
    assert.deepEqual(
      merged.map((item) => item.id),
      ["a", "b", "c"],
    );
  });

  it("returns the existing list untouched when nothing came back", () => {
    const existing = [medicine({ id: "a" })];
    assert.deepEqual(mergeMedicines(existing, []), existing);
  });
});

describe("buildCounterResults", () => {
  const local = [
    medicine({ id: "a", name: "Acnestar Gel" }),
    medicine({ id: "b", name: "Betnovate Cream", composition: "Betamethasone" }),
    medicine({ id: "c", name: "Retino-A", isActive: false }),
  ];

  it("shows the whole active catalogue when nothing is typed", () => {
    const results = buildCounterResults({
      local,
      remote: [],
      query: "",
      category: null,
    });
    assert.deepEqual(
      results.map((item) => item.id),
      ["a", "b"],
    );
  });

  // The point of the fix: an item past the loaded page is reachable.
  it("includes server rows the counter does not hold locally", () => {
    const results = buildCounterResults({
      local,
      remote: [medicine({ id: "z", name: "Zenflox Eye Drops" })],
      query: "zen",
      category: null,
    });
    assert.deepEqual(
      results.map((item) => item.id),
      ["z"],
    );
  });

  // Local matches appear on the first keystroke, before the round trip lands.
  it("leads with the locally-held matches", () => {
    const results = buildCounterResults({
      local,
      remote: [
        medicine({ id: "a", name: "Acnestar Gel" }),
        medicine({ id: "z", name: "Acnestar Soap" }),
      ],
      query: "acnestar",
      category: null,
    });
    assert.deepEqual(
      results.map((item) => item.id),
      ["a", "z"],
    );
  });

  it("never lists an item twice when both sides return it", () => {
    const results = buildCounterResults({
      local,
      remote: [medicine({ id: "a", name: "Acnestar Gel" })],
      query: "acnestar",
      category: null,
    });
    assert.equal(results.length, 1);
  });

  it("keeps inactive items out, wherever they came from", () => {
    const results = buildCounterResults({
      local,
      remote: [medicine({ id: "y", name: "Retino-AC", isActive: false })],
      query: "retino",
      category: null,
    });
    assert.deepEqual(results, []);
  });

  it("applies the category chip on top of the search", () => {
    const results = buildCounterResults({
      local: [
        medicine({ id: "a", name: "Acnestar Gel", category: "Gel" }),
        medicine({ id: "b", name: "Acnestar Soap", category: "Soap" }),
      ],
      remote: [],
      query: "acnestar",
      category: "Soap",
    });
    assert.deepEqual(
      results.map((item) => item.id),
      ["b"],
    );
  });
});
