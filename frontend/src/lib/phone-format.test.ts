import assert from "node:assert/strict";
import test from "node:test";

import {
  formatPhoneForDisplay,
  formatPhoneForInput,
  getPhoneCurrency,
  isOptionalPhoneValidForCurrency,
  isPhoneValidForCurrency,
  normalizePhoneForApi,
} from "./phone-format.ts";

test("phone format defaults resolve to INR", () => {
  assert.equal(getPhoneCurrency(), "INR");
  assert.equal(getPhoneCurrency("USD"), "INR");
});

test("indian local numbers format and normalize correctly", () => {
  assert.equal(formatPhoneForInput("9876543210"), "98765 43210");
  assert.equal(normalizePhoneForApi("98765 43210"), "+919876543210");
  assert.equal(formatPhoneForDisplay("9876543210"), "+91 98765 43210");
});

test("indian numbers with +91 stay in india-first shape", () => {
  assert.equal(formatPhoneForInput("+919876543210"), "+91 98765 43210");
  assert.equal(normalizePhoneForApi("+91 98765 43210"), "+919876543210");
});

test("a mobile number that itself starts with 91 keeps all its digits", () => {
  assert.equal(formatPhoneForInput("9123456780"), "91234 56780");
  assert.equal(normalizePhoneForApi("91234 56780"), "+919123456780");
  assert.equal(formatPhoneForDisplay("9123456780"), "+91 91234 56780");
  // Typed key by key, it never turns into "+91 …" part-way.
  for (let i = 1; i <= 10; i += 1) {
    assert.ok(!formatPhoneForInput("9123456780".slice(0, i)).startsWith("+"));
  }
});

test("91 is read as the country code when typed with + or beyond 10 digits", () => {
  assert.equal(formatPhoneForInput("919876543210"), "+91 98765 43210");
  assert.equal(formatPhoneForInput("+91 98765"), "+91 98765");
  assert.equal(formatPhoneForInput("+91"), "+91");
  // A stored +91 number re-opened for editing stays as it was.
  assert.equal(formatPhoneForInput("+919123456780"), "+91 91234 56780");
});

test("invalid indian phone lengths are rejected", () => {
  assert.equal(isPhoneValidForCurrency("12345"), false);
  assert.equal(isPhoneValidForCurrency("+1 555 000 0000"), false);
  assert.equal(isPhoneValidForCurrency("9876543210"), true);
  assert.equal(isOptionalPhoneValidForCurrency(""), true);
});

test("a ten-digit mobile starting with 91 stays a national number", () => {
  assert.equal(formatPhoneForInput("9123456789"), "91234 56789");
  // Typed one key at a time, the field never jumps to a country code.
  assert.equal(formatPhoneForInput("91"), "91");
  assert.equal(formatPhoneForInput("912"), "912");
  // Written with the country code, or too long to be national, it is one.
  assert.equal(formatPhoneForInput("+91 91234 56789"), "+91 91234 56789");
  assert.equal(formatPhoneForInput("919123456789"), "+91 91234 56789");
});

test("digits past ten are dropped from the end, never shifting the number", () => {
  // An eleventh keystroke used to keep the LAST ten digits, pushing the first
  // one out of the field.
  assert.equal(formatPhoneForInput("98765432101"), "98765 43210");
  assert.equal(formatPhoneForInput("98765 432101"), "98765 43210");
  // A national number starting 91 does not become a country code on key 11.
  assert.equal(formatPhoneForInput("91234567891"), "91234 56789");
  // With the country code written, the national part is capped the same way.
  assert.equal(formatPhoneForInput("+91 98765 432101"), "+91 98765 43210");
  // A pasted 91 + ten digits, or a trunk 0 + ten digits, still resolve.
  assert.equal(formatPhoneForInput("919876543210"), "+91 98765 43210");
  assert.equal(formatPhoneForInput("09876543210"), "98765 43210");
});

test("given the current value, a keystroke past ten digits is ignored", () => {
  // Typed anywhere in a full number: nothing already entered is replaced.
  assert.equal(
    formatPhoneForInput("981765 43210", "INR", "98765 43210"),
    "98765 43210",
  );
  assert.equal(
    formatPhoneForInput("98765 432109", "INR", "98765 43210"),
    "98765 43210",
  );
  assert.equal(
    formatPhoneForInput("+91 98765 432109", "INR", "+91 98765 43210"),
    "+91 98765 43210",
  );
  // Below the limit the new value is taken as usual.
  assert.equal(formatPhoneForInput("98765 4321", "INR", "98765 432"), "98765 4321");
  assert.equal(formatPhoneForInput("", "INR", "98765 43210"), "");
});
