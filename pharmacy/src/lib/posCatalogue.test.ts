import assert from "node:assert/strict";
import test from "node:test";

import { indexCatalogue, searchCatalogue, type PosProduct } from "./posCatalogue";

const product = (name: string, extra: Partial<PosProduct> = {}): PosProduct => ({
  id: name,
  code: `C-${name.slice(0, 3).toUpperCase()}`,
  name,
  mrp: 10,
  sellingPrice: 10,
  gstPercent: 12,
  stockQty: 5,
  ...extra,
});

const items = [
  product("Audit Dolo 650 Tablet", { genericName: "Paracetamol" }),
  product("Cetirizine 10mg Tablet", { genericName: "Cetirizine" }),
  product("CETAPHIL DAM LOTION"),
  product("Tab Cetzine", { genericName: "Levocetirizine" }),
  product("Glow Cream", { composition: "Cetrimide 0.5%", manufacturer: "Cetco Labs" }),
  product("Zinc Syrup", { barcode: "8901234567890", code: "ZNC-01" }),
];
const index = indexCatalogue(items);
const names = (query: string) => searchCatalogue(index, query).map((item) => item.name);

test("a name starting with the text comes first, then a later word, the salt, then anywhere", () => {
  assert.deepEqual(names("cet"), [
    "CETAPHIL DAM LOTION",
    "Cetirizine 10mg Tablet",
    "Tab Cetzine",
    "Glow Cream",
    "Audit Dolo 650 Tablet",
  ]);
});

test("an exact code or barcode is found, case does not matter", () => {
  assert.deepEqual(names("8901234567890"), ["Zinc Syrup"]);
  assert.deepEqual(names("znc-01"), ["Zinc Syrup"]);
  assert.deepEqual(names("  PARACETAMOL "), ["Audit Dolo 650 Tablet"]);
});

test("no text lists everything A to Z; no match lists nothing", () => {
  assert.equal(names("")[0], "Audit Dolo 650 Tablet");
  assert.equal(names("").length, items.length);
  assert.deepEqual(names("xyz"), []);
});
