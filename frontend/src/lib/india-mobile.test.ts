import assert from "node:assert/strict";
import test from "node:test";
import { compactMobile, isIndianMobile } from "./india-mobile.ts";

test("accepts a ten-digit mobile, with or without +91", () => {
  assert.equal(isIndianMobile("9876543210"), true);
  assert.equal(isIndianMobile("+919876543210"), true);
  assert.equal(isIndianMobile("98765 43210"), true);
  assert.equal(isIndianMobile("98765-43210"), true);
});

test("refuses short numbers, landline-style starts and letters", () => {
  assert.equal(isIndianMobile(""), false);
  assert.equal(isIndianMobile("98765"), false);
  assert.equal(isIndianMobile("5876543210"), false);
  assert.equal(isIndianMobile("98765432ab"), false);
});

test("sends the number without spaces or dashes", () => {
  assert.equal(compactMobile("98765 43210"), "9876543210");
  assert.equal(compactMobile("+91 98765-43210"), "+919876543210");
});
