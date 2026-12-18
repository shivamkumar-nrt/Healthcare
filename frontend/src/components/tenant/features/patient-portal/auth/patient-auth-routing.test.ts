import assert from "node:assert/strict";
import test from "node:test";

import { buildPatientPostAuthPath } from "./patient-auth-routing.ts";

test("defaults post-auth redirects to the patient dashboard", () => {
  assert.equal(buildPatientPostAuthPath({}), "/");
});

test("preserves patient next paths and carries clinic context", () => {
  assert.equal(
    buildPatientPostAuthPath({
      next: "/",
      tenantSlug: "gojo-taro-hospital",
    }),
    "/?tenantSlug=gojo-taro-hospital",
  );
});

test("ignores non-patient next paths for safety", () => {
  assert.equal(
    buildPatientPostAuthPath({
      next: "/dashboard/overview",
      tenantSlug: "gojo-taro-hospital",
    }),
    "/?tenantSlug=gojo-taro-hospital",
  );
});
