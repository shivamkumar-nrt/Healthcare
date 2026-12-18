import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isStockRangeValid,
  isValidSupplierPhone,
} from "./procedure-inventory-validation.ts";

describe("isValidSupplierPhone", () => {
  it("accepts a 10-digit number, with or without +91 and separators", () => {
    assert.equal(isValidSupplierPhone("9876543210"), true);
    assert.equal(isValidSupplierPhone("+91 98765 43210"), true);
    assert.equal(isValidSupplierPhone("91-9876543210"), true);
  });

  it("refuses letters and wrong lengths", () => {
    assert.equal(isValidSupplierPhone("jhdsahjdfsaj"), false);
    assert.equal(isValidSupplierPhone("98765abc10"), false);
    assert.equal(isValidSupplierPhone("12345"), false);
    assert.equal(isValidSupplierPhone("98765432101234"), false);
  });
});

describe("isStockRangeValid", () => {
  it("allows min up to max, and any min when no max is set", () => {
    assert.equal(isStockRangeValid("5", "10"), true);
    assert.equal(isStockRangeValid("10", "10"), true);
    assert.equal(isStockRangeValid("10", "0"), true);
    assert.equal(isStockRangeValid("", ""), true);
  });

  it("refuses min above max", () => {
    assert.equal(isStockRangeValid("20", "10"), false);
  });
});
