import assert from "node:assert/strict";
import test from "node:test";

import { fieldForRegisterError } from "./onboarding-register.ts";

test("places the server's signup refusals under the field they are about", () => {
  assert.equal(fieldForRegisterError("Tenant slug already exists."), "slug");
  assert.equal(fieldForRegisterError("This slug is reserved and cannot be used."), "slug");
  assert.equal(fieldForRegisterError("Email already exists."), "email");
  assert.equal(fieldForRegisterError("Password must include at least one number."), "password");
  assert.equal(fieldForRegisterError("phone must be a valid Indian phone number."), "phone");
});

test("leaves messages about no single field to the toast", () => {
  assert.equal(
    fieldForRegisterError("This subdomain or email is already being used by another signup in progress."),
    null,
  );
  assert.equal(
    fieldForRegisterError("We could not send the verification code right now. Please try again in a moment."),
    null,
  );
});

test("reads the server's plain wording of its built-in checks", () => {
  // The API now words class-validator's defaults for people (Facility name, New password).
  assert.equal(fieldForRegisterError("Facility name is required."), "facilityName");
  assert.equal(fieldForRegisterError("Email must be a valid email address."), "email");
  assert.equal(fieldForRegisterError("Phone is not in the right format."), "phone");
});
