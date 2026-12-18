import assert from "node:assert/strict";
import test from "node:test";

import { isPharmacyAccessDenied } from "./pharmacy-access.ts";

test("a pharmacist is stopped only when every branch of theirs is closed to the hospital pharmacy", () => {
  assert.equal(isPharmacyAccessDenied(["json"], ["json"]), true);
  assert.equal(isPharmacyAccessDenied(["json", "mumbai"], ["json"]), false);
  assert.equal(isPharmacyAccessDenied(["mumbai"], []), false);
  assert.equal(isPharmacyAccessDenied([], ["json"]), false);
});
