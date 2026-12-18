import assert from "node:assert/strict";
import test from "node:test";

import { isCompleteOtp, validateCredentials } from "./loginValidation";

test("credentials need a valid, bounded email and a password", () => {
  assert.equal(validateCredentials(" staff@clinic.in ", "x"), null);
  assert.match(validateCredentials("", "x") ?? "", /work email/);
  assert.match(validateCredentials("not-an-email", "x") ?? "", /valid email/);
  assert.match(validateCredentials(`${"a".repeat(250)}@b.in`, "x") ?? "", /valid email/);
  assert.match(validateCredentials("staff@clinic.in", "") ?? "", /password/);
  assert.match(validateCredentials("staff@clinic.in", "x".repeat(129)) ?? "", /at most 128/);
});

test("codes are exactly six digits", () => {
  assert.equal(isCompleteOtp("012345"), true);
  for (const bad of ["1234", "12345", "1234567", "12a456", ""]) {
    assert.equal(isCompleteOtp(bad), false, bad);
  }
});
