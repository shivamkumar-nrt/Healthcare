import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  formatCurrencyAmount,
  formatCurrencySummary,
  normalizeCurrencyCode,
} from "./currency-format.ts";

describe("currency format helpers", () => {
  test("formats single-currency amounts with the provided currency", () => {
    assert.equal(formatCurrencyAmount(1250, "usd"), "$1,250");
    assert.equal(
      formatCurrencyAmount(850, "INR"),
      new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      }).format(850),
    );
  });

  test("groups mixed-currency totals without merging them together", () => {
    assert.equal(
      formatCurrencySummary([
        { amount: 1500, currency: "INR" },
        { amount: 250, currency: "USD" },
        { amount: 500, currency: "INR" },
      ]),
      `INR${String.fromCharCode(160)}2,000 + USD${String.fromCharCode(160)}250`,
    );
  });

  test("falls back to INR for invalid or missing currency codes", () => {
    assert.equal(normalizeCurrencyCode(""), "INR");
    assert.equal(normalizeCurrencyCode("rupees"), "INR");
    assert.equal(
      formatCurrencyAmount(99, null),
      new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      }).format(99),
    );
  });

  test("uses non-Indian digit grouping for non-INR currencies", () => {
    assert.equal(formatCurrencyAmount(1_000_000, "USD"), "$1,000,000");
    assert.equal(
      formatCurrencySummary([{ amount: 1_000_000, currency: "AED" }]),
      `AED${String.fromCharCode(160)}1,000,000`,
    );
  });
});
