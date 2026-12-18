import assert from "node:assert/strict";
import test from "node:test";

import {
  addToPharmacyCart,
  estimatePharmacyDeliveryCharge,
  pharmacyCartGoodsTotal,
  pharmacyOrderRoundOff,
  pharmacyUnitPrice,
} from "./patient-pharmacy.helpers.ts";

// The catalogue's unit price is the server's GST-inclusive figure; the browser
// never adds tax itself.
test("the cart prices a unit at the server's GST-inclusive price", () => {
  const cart = addToPharmacyCart([], {
    id: "m1",
    name: "Cough syrup",
    sellingPrice: 100,
    unitPriceInclTax: 112,
  });
  assert.equal(cart[0].unitPrice, 112);
  assert.equal(pharmacyUnitPrice({ sellingPrice: 100, unitPriceInclTax: 112 }), 112);
});

test("an item without a server price falls back to its list price", () => {
  assert.equal(pharmacyUnitPrice({ sellingPrice: 45 }), 45);
  assert.equal(pharmacyUnitPrice({ sellingPrice: 45, unitPriceInclTax: null }), 45);
});

test("the goods total rounds to the rupee only when the pharmacy's bill does", () => {
  const cart = [
    { medicineId: "m1", name: "a", unitPrice: 2.24, qty: 1 },
    { medicineId: "m2", name: "b", unitPrice: 105, qty: 2 },
  ];
  // 2.24 + 210 = 212.24 -> 212 with a -0.24 round-off.
  assert.deepEqual(pharmacyCartGoodsTotal(cart, true), {
    lines: 212.24,
    roundOff: -0.24,
    total: 212,
  });
  assert.deepEqual(pharmacyCartGoodsTotal(cart, false), {
    lines: 212.24,
    roundOff: 0,
    total: 212.24,
  });
  // Rounds up as well as down.
  assert.deepEqual(
    pharmacyCartGoodsTotal([{ medicineId: "m3", name: "c", unitPrice: 33.6, qty: 1 }], true),
    { lines: 33.6, roundOff: 0.4, total: 34 },
  );
});

test("delivery is decided on the rounded goods total, as the server decides it", () => {
  const cart = [{ medicineId: "m1", name: "a", unitPrice: 499.6, qty: 1 }];
  const goods = pharmacyCartGoodsTotal(cart, true);
  assert.equal(goods.total, 500);
  assert.equal(
    estimatePharmacyDeliveryCharge("delivery", goods.total, {
      deliveryCharge: 40,
      freeDeliveryAbove: 500,
    }),
    0,
  );
});

test("a placed order states its round-off against its GST-inclusive lines", () => {
  assert.equal(
    pharmacyOrderRoundOff({ subtotal: 2, items: [{ amount: 2.24 }] }),
    -0.24,
  );
  assert.equal(
    pharmacyOrderRoundOff({ subtotal: 112, items: [{ amount: 56 }, { amount: 56 }] }),
    0,
  );
});
