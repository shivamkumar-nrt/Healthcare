import assert from "node:assert/strict";
import test from "node:test";

import { discountPercentForAmount, lineDiscountAmount } from "./posDiscount";

test("a line's discount in rupees is its gross times its percent", () => {
  assert.equal(lineDiscountAmount({ mrpTotal: 250, discountPercent: 10 }), 25);
  assert.equal(lineDiscountAmount({ mrpTotal: 99.99, discountPercent: 0 }), 0);
});

test("rupees become the percent that gives the same rupees back", () => {
  const percent = discountPercentForAmount(15, 137);
  assert.equal(lineDiscountAmount({ mrpTotal: 137, discountPercent: percent }), 15);
  assert.equal(discountPercentForAmount(25, 250), 10);
});

test("a rupee discount is never negative and never more than the line", () => {
  assert.equal(discountPercentForAmount(-5, 100), 0);
  assert.equal(discountPercentForAmount(500, 100), 100);
  assert.equal(discountPercentForAmount(5, 0), 0);
});
