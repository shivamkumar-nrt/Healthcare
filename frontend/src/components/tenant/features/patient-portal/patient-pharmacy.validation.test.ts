import assert from "node:assert/strict";
import test from "node:test";

import {
  EMPTY_PHARMACY_CHECKOUT,
  PATIENT_PHARMACY_MAX_LENGTHS,
  buildPatientPharmacyOrderPayload,
  patientPharmacyCheckoutSchema,
  resolvePatientPharmacyServerErrorField,
  stripServerFieldPrefix,
} from "./patient-pharmacy.validation.ts";
import {
  PHARMACY_MAX_LINE_QTY,
  PHARMACY_MAX_ORDER_LINES,
  addToPharmacyCart,
  describePharmacyOrderStatus,
  estimatePharmacyDeliveryCharge,
  pharmacyCartSubtotal,
  setPharmacyCartQty,
} from "./patient-pharmacy.helpers.ts";

function issuePaths(result: ReturnType<typeof patientPharmacyCheckoutSchema.safeParse>) {
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
}

test("pickup needs no address or PIN code", () => {
  const result = patientPharmacyCheckoutSchema.safeParse(EMPTY_PHARMACY_CHECKOUT);
  assert.equal(result.success, true);
});

test("delivery requires an address and a valid PIN code", () => {
  const result = patientPharmacyCheckoutSchema.safeParse({
    ...EMPTY_PHARMACY_CHECKOUT,
    fulfilment: "delivery",
  });
  assert.deepEqual(issuePaths(result).sort(), ["address", "pincode"]);
});

test("delivery rejects a PIN code that is not six digits or starts with 0", () => {
  for (const pincode of ["56001", "5600011", "012345", "56OO01"]) {
    const result = patientPharmacyCheckoutSchema.safeParse({
      ...EMPTY_PHARMACY_CHECKOUT,
      fulfilment: "delivery",
      address: "12 MG Road",
      pincode,
    });
    assert.deepEqual(issuePaths(result), ["pincode"], pincode);
  }
});

test("delivery accepts a complete address", () => {
  const result = patientPharmacyCheckoutSchema.safeParse({
    ...EMPTY_PHARMACY_CHECKOUT,
    fulfilment: "delivery",
    address: "12 MG Road, Bengaluru",
    pincode: " 560001 ",
  });
  assert.equal(result.success, true);
});

test("addresses and notes longer than the backend limit are rejected", () => {
  const result = patientPharmacyCheckoutSchema.safeParse({
    ...EMPTY_PHARMACY_CHECKOUT,
    notes: "n".repeat(PATIENT_PHARMACY_MAX_LENGTHS.notes + 1),
  });
  assert.deepEqual(issuePaths(result), ["notes"]);
});

test("an unknown fulfilment is rejected", () => {
  const result = patientPharmacyCheckoutSchema.safeParse({
    ...EMPTY_PHARMACY_CHECKOUT,
    fulfilment: "drone",
  });
  assert.deepEqual(issuePaths(result), ["fulfilment"]);
});

test("server field errors map back to the form fields", () => {
  assert.equal(
    resolvePatientPharmacyServerErrorField(
      "pincode: the pharmacy does not deliver to 400001 yet.",
    ),
    "pincode",
  );
  assert.equal(
    resolvePatientPharmacyServerErrorField("address: enter the delivery address."),
    "address",
  );
  assert.equal(
    resolvePatientPharmacyServerErrorField(
      "fulfilment: home delivery is not offered by this pharmacy.",
    ),
    "fulfilment",
  );
  assert.equal(
    resolvePatientPharmacyServerErrorField("items: only 2 of Crocin in stock."),
    null,
  );
  assert.equal(
    stripServerFieldPrefix("items: only 2 of Crocin in stock."),
    "Only 2 of Crocin in stock.",
  );
});

test("the order payload carries ids and quantities only, never a price", () => {
  const payload = buildPatientPharmacyOrderPayload(
    { fulfilment: "pickup", address: "ignored", pincode: "560001", notes: "" },
    [{ medicineId: "m1", qty: 2, unitPrice: 30, name: "Crocin" } as never],
  );
  assert.deepEqual(payload, {
    items: [{ medicineId: "m1", qty: 2 }],
    fulfilment: "pickup",
  });
});

test("a delivery payload includes the trimmed address and PIN code", () => {
  const payload = buildPatientPharmacyOrderPayload(
    {
      fulfilment: "delivery",
      address: " 12 MG Road ",
      pincode: " 560001 ",
      notes: " ring twice ",
    },
    [{ medicineId: "m1", qty: 1 }],
  );
  assert.deepEqual(payload, {
    items: [{ medicineId: "m1", qty: 1 }],
    fulfilment: "delivery",
    address: "12 MG Road",
    pincode: "560001",
    notes: "ring twice",
  });
});

test("the cart adds, increments, clamps and removes lines", () => {
  const item = { id: "m1", name: "Crocin", sellingPrice: 30 };
  let cart = addToPharmacyCart([], item);
  cart = addToPharmacyCart(cart, item);
  assert.equal(cart[0].qty, 2);
  cart = setPharmacyCartQty(cart, "m1", 999);
  assert.equal(cart[0].qty, PHARMACY_MAX_LINE_QTY);
  cart = setPharmacyCartQty(cart, "m1", 0);
  assert.deepEqual(cart, []);
});

test("the cart stops at the most lines one order may carry", () => {
  let cart = addToPharmacyCart([], { id: "m0", name: "x", sellingPrice: 1 });
  for (let index = 1; index < PHARMACY_MAX_ORDER_LINES + 3; index += 1) {
    cart = addToPharmacyCart(cart, { id: `m${index}`, name: "x", sellingPrice: 1 });
  }
  assert.equal(cart.length, PHARMACY_MAX_ORDER_LINES);
});

test("the estimate mirrors the server's delivery rule", () => {
  const cart = [
    { medicineId: "m1", name: "a", unitPrice: 10.5, qty: 3 },
    { medicineId: "m2", name: "b", unitPrice: 99.99, qty: 1 },
  ];
  assert.equal(pharmacyCartSubtotal(cart), 131.49);
  const terms = { deliveryCharge: 40, freeDeliveryAbove: 500 };
  assert.equal(estimatePharmacyDeliveryCharge("pickup", 100, terms), 0);
  assert.equal(estimatePharmacyDeliveryCharge("delivery", 100, terms), 40);
  assert.equal(estimatePharmacyDeliveryCharge("delivery", 500, terms), 0);
});

test("order status wording", () => {
  assert.equal(
    describePharmacyOrderStatus({
      status: "Held",
      paymentStatus: "pending",
      fulfilment: "pickup",
    }).label,
    "Awaiting payment",
  );
  assert.equal(
    describePharmacyOrderStatus({
      status: "Held",
      paymentStatus: "not_requested",
      fulfilment: "pickup",
    }).label,
    "Ready · pay at pickup",
  );
  assert.equal(
    describePharmacyOrderStatus({
      status: "Released",
      paymentStatus: "not_requested",
      fulfilment: "delivery",
    }).tone,
    "critical",
  );
});
