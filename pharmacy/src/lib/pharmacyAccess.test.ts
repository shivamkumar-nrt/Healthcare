import assert from "node:assert/strict";
import test from "node:test";

import { isPharmacyAccessDenied } from "./pharmacyAccess";

test("a hospital user is stopped only when every branch of theirs is closed to the hospital pharmacy", () => {
  assert.equal(isPharmacyAccessDenied(["json"], ["json"]), true);
  assert.equal(isPharmacyAccessDenied(["json", "mumbai"], ["json"]), false);
  assert.equal(isPharmacyAccessDenied(["mumbai"], []), false);
});

test("a user with no branch is left to the app's own message", () => {
  assert.equal(isPharmacyAccessDenied([], ["json"]), false);
});
