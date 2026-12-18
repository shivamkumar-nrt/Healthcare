import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  buildInvoiceDiscountSchema,
  discountRupees,
} from "./invoice-discount.helpers.ts";

describe("additional discount at payment", () => {
  test("turns a percentage of the amount due into rupees", () => {
    assert.equal(discountRupees("percent", 10, 1250), 125);
    // 50% of a Rs 1,150 balance on a Rs 3,500 bill is Rs 575, not Rs 1,750.
    assert.equal(discountRupees("percent", 50, 1150), 575);
    assert.equal(discountRupees("percent", 100, 1150), 1150);
    assert.equal(discountRupees("amount", 99.999, 1250), 100);
    assert.equal(discountRupees("amount", Number.NaN, 1250), 0);
  });

  test("accepts up to the amount due, with a reason", () => {
    const schema = buildInvoiceDiscountSchema({ amountDue: 400 });
    assert.equal(
      schema.safeParse({ mode: "amount", value: "400", reason: "Settle" })
        .success,
      true,
    );
    assert.equal(
      schema.safeParse({ mode: "percent", value: "100", reason: "Settle" })
        .success,
      true,
    );
  });

  test("refuses more than is due, over 100%, or no reason", () => {
    const schema = buildInvoiceDiscountSchema({ amountDue: 400 });
    assert.equal(
      schema.safeParse({ mode: "amount", value: "401", reason: "x" }).success,
      false,
    );
    assert.equal(
      schema.safeParse({ mode: "percent", value: "100.5", reason: "x" }).success,
      false,
    );
    assert.equal(
      schema.safeParse({ mode: "percent", value: "150", reason: "x" }).success,
      false,
    );
    assert.equal(
      schema.safeParse({ mode: "amount", value: "10", reason: "  " }).success,
      false,
    );
  });
});
