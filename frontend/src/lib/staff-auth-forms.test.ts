import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildNewPasswordSchema,
  existingPasswordSchema,
  otpCodeSchema,
  resolveStaffAuthErrorField,
  staffEmailSchema,
} from "./staff-auth-forms.ts";
import { DEFAULT_TENANT_PASSWORD_POLICY } from "./password-policy.ts";

test("one-time codes are exactly six digits", () => {
  assert.equal(otpCodeSchema.safeParse("012345").success, true);
  for (const bad of ["12345", "1234567", "12a456", " 123456", ""]) {
    assert.equal(otpCodeSchema.safeParse(bad).success, false, bad);
  }
});

test("emails are checked and bounded like the server", () => {
  assert.equal(staffEmailSchema.safeParse(" a@b.co ").success, true);
  assert.equal(staffEmailSchema.safeParse("not-an-email").success, false);
  assert.equal(
    staffEmailSchema.safeParse(`${"a".repeat(250)}@b.co`).success,
    false,
  );
});

test("passwords are bounded at 128 characters", () => {
  assert.equal(existingPasswordSchema.safeParse("x".repeat(128)).success, true);
  assert.equal(existingPasswordSchema.safeParse("x".repeat(129)).success, false);
  assert.equal(existingPasswordSchema.safeParse("").success, false);
});

test("new passwords follow the loaded policy, and only shared bounds before", () => {
  const unloaded = buildNewPasswordSchema(null);
  assert.equal(unloaded.safeParse("abcdef").success, true);
  assert.equal(unloaded.safeParse("abcde").success, false);

  const policy = buildNewPasswordSchema(DEFAULT_TENANT_PASSWORD_POLICY);
  const result = policy.safeParse("password1!");
  assert.equal(result.success, false);
  if (!result.success) {
    assert.match(result.error.issues[0].message, /uppercase/);
  }
  assert.equal(policy.safeParse("Password1!").success, true);
});

test("server messages map to the field they are about", () => {
  assert.equal(
    resolveStaffAuthErrorField("Current password is incorrect"),
    "currentPassword",
  );
  assert.equal(
    resolveStaffAuthErrorField("Password must include at least one number."),
    "newPassword",
  );
  assert.equal(
    resolveStaffAuthErrorField("You cannot reuse your last 5 passwords."),
    "newPassword",
  );
  assert.equal(resolveStaffAuthErrorField("Invalid or expired OTP"), "code");
  assert.equal(
    resolveStaffAuthErrorField("Invalid authenticator code."),
    "code",
  );
  assert.equal(
    resolveStaffAuthErrorField("Too many failed sign-in attempts."),
    null,
  );
});

test("reads the server's plain wording of its built-in checks", () => {
  assert.equal(
    resolveStaffAuthErrorField("New password must be at least 8 characters."),
    "newPassword",
  );
  assert.equal(resolveStaffAuthErrorField("Code must be text."), "code");
  assert.equal(
    resolveStaffAuthErrorField("Email must be a valid email address."),
    "email",
  );
});
