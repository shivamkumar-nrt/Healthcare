import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  isMedicineColumnServerSortable,
  mapMedicineSortingToApi,
} from "./medicine-list.helpers.ts";

describe("medicine list helpers", () => {
  test("mapMedicineSortingToApi returns the backend default when no sort is active", () => {
    assert.equal(mapMedicineSortingToApi([]), "createdAt:DESC");
  });

  test("mapMedicineSortingToApi maps supported columns to backend sort strings", () => {
    assert.equal(
      mapMedicineSortingToApi([{ id: "stockQty", desc: false }]),
      "stockQty:ASC",
    );
    assert.equal(
      mapMedicineSortingToApi([{ id: "mrp", desc: true }]),
      "mrp:DESC",
    );
  });

  test("mapMedicineSortingToApi falls back for unsupported columns", () => {
    assert.equal(
      mapMedicineSortingToApi([{ id: "supplierName", desc: false }]),
      "createdAt:DESC",
    );
  });

  test("isMedicineColumnServerSortable only allows columns backed by the API", () => {
    assert.equal(isMedicineColumnServerSortable("batchNo"), true);
    assert.equal(isMedicineColumnServerSortable("rackLocation"), true);
    assert.equal(isMedicineColumnServerSortable("supplierName"), false);
  });
});
