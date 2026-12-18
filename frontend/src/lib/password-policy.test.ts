import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_TENANT_PASSWORD_POLICY,
  describePasswordPolicy,
  findPasswordPolicyViolation,
} from "./password-policy.ts";

test("refuses each rule the default clinic policy sets", () => {
  const cases: Array<[string, RegExp]> = [
    ["Pa1!", /at least 8 characters/],
    ["password1!", /uppercase/],
    ["PASSWORD1!", /lowercase/],
    ["Password!!", /number/],
    ["Password12", /special character/],
    ["Password1!~", /may only use/],
  ];
  for (const [password, rule] of cases) {
    assert.match(findPasswordPolicyViolation(password, DEFAULT_TENANT_PASSWORD_POLICY) ?? "", rule, password);
  }
});

test("accepts a password meeting every rule", () => {
  assert.equal(findPasswordPolicyViolation("Str0ng#Pass", DEFAULT_TENANT_PASSWORD_POLICY), null);
});

test("follows a clinic's own relaxed or stricter policy", () => {
  const relaxed = {
    ...DEFAULT_TENANT_PASSWORD_POLICY,
    requireSpecialChars: false,
    requireUppercase: false,
  };
  assert.equal(findPasswordPolicyViolation("lowercase1", relaxed), null);
  const strict = { ...DEFAULT_TENANT_PASSWORD_POLICY, minPasswordLength: 14 };
  assert.match(findPasswordPolicyViolation("Str0ng#Pass", strict) ?? "", /at least 14/);
});

test("describes the rules for the field hint", () => {
  assert.equal(
    describePasswordPolicy(DEFAULT_TENANT_PASSWORD_POLICY),
    "Use at least 8 characters, an uppercase letter, a lowercase letter, a number, a special character.",
  );
});
