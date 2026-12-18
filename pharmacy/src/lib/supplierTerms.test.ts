import assert from "node:assert/strict";
import test from "node:test";

import { applySupplierTerms, suggestedRate, termsHint, type SupplierPurchaseTerms } from "./supplierTerms";

const terms = (overrides: Partial<SupplierPurchaseTerms>): SupplierPurchaseTerms => ({
  medicineId: "m-1",
  listRate: 300,
  contractRate: null,
  contract: null,
  scheme: null,
  ...overrides,
});

test("the suggested rate is the contract rate, else the item master's, else none", () => {
  assert.equal(suggestedRate(terms({ contractRate: 282 })), "282");
  assert.equal(suggestedRate(terms({})), "300");
  assert.equal(suggestedRate(terms({ listRate: undefined, contractRate: undefined })), null);
  assert.equal(suggestedRate(undefined), null);
});

test("lines the form filled take the contract rate; a rate the buyer typed is kept", () => {
  const lines = [
    { key: "a", medicineId: "m-1", unitPrice: "300" }, // filled from the master
    { key: "b", medicineId: "m-2", unitPrice: "95" }, // typed by the buyer
    { key: "c", medicineId: "m-3", unitPrice: "" }, // blank
    { key: "d", medicineId: "m-4", unitPrice: "40" }, // no terms for it
  ];
  const map = new Map([
    ["m-1", terms({ medicineId: "m-1", contractRate: 282, contract: { id: "c", name: "FY27", validTo: "2027-03-31" } })],
    ["m-2", terms({ medicineId: "m-2", contractRate: 90 })],
    ["m-3", terms({ medicineId: "m-3", listRate: 12 })],
  ]);
  const result = applySupplierTerms(lines, map, { a: "300", b: "100" });
  assert.deepEqual(
    result.lines.map((line) => line.unitPrice),
    ["282", "95", "12", "40"],
  );
  assert.equal(result.changed, true);
  assert.deepEqual(result.autoRates, { a: "282", b: "100", c: "12" });
});

test("switching supplier reprices the filled lines again, and changes nothing a second time", () => {
  const first = applySupplierTerms(
    [{ key: "a", medicineId: "m-1", unitPrice: "282" }],
    new Map([["m-1", terms({ listRate: 300 })]]),
    { a: "282" },
  );
  assert.equal(first.lines[0].unitPrice, "300");
  const again = applySupplierTerms(first.lines, new Map([["m-1", terms({ listRate: 300 })]]), first.autoRates);
  assert.equal(again.changed, false);
});

test("the hint names the contract, or what it would be, and any scheme", () => {
  const onContract = terms({ contractRate: 282, contract: { id: "c", name: "FY27", validTo: "2027-03-31" } });
  assert.equal(termsHint(onContract, "282"), "Contract rate (FY27)");
  assert.equal(termsHint(onContract, "290"), "Contract: 282");
  assert.equal(
    termsHint(terms({ scheme: { id: "s", name: "10+1", buyQty: 10, freeQty: 1 } }), "300"),
    "Scheme 10+1",
  );
  assert.equal(termsHint(terms({}), "300"), null);
});

test("run twice from the same snapshot, as React may run an updater, it reprices the same way", () => {
  const lines = [{ key: "a", medicineId: "m-1", unitPrice: "300" }];
  const map = new Map([["m-1", terms({ contractRate: 270 })]]);
  const snapshot = { a: "300" };
  const first = applySupplierTerms(lines, map, snapshot);
  const second = applySupplierTerms(lines, map, snapshot);
  assert.deepEqual(second, first);
  assert.equal(second.lines[0].unitPrice, "270");
});
