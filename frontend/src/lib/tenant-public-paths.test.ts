import assert from "node:assert/strict";
import test from "node:test";

import {
  isTenantPublicClinicPath,
  normalizeTenantPublicClinicPath,
} from "./tenant-public-paths.ts";

test("normalizes tenant landing paths with and without the internal tenant prefix", () => {
  assert.equal(normalizeTenantPublicClinicPath("/"), "/");
  assert.equal(normalizeTenantPublicClinicPath("/tenant"), "/");
  assert.equal(normalizeTenantPublicClinicPath("/tenant/about"), "/about");
  assert.equal(
    normalizeTenantPublicClinicPath("/tenant/clinic/doctors/abc"),
    "/clinic/doctors/abc",
  );
});

test("allows public tenant landing pages and rejects protected tenant app pages", () => {
  assert.equal(isTenantPublicClinicPath("/tenant"), true);
  assert.equal(isTenantPublicClinicPath("/tenant/services"), true);
  assert.equal(isTenantPublicClinicPath("/tenant/doctors/doctor-1"), true);
  assert.equal(isTenantPublicClinicPath("/tenant/clinic/book-appointment"), true);
  assert.equal(isTenantPublicClinicPath("/tenant/dashboard/overview"), false);
  assert.equal(isTenantPublicClinicPath("/tenant/administration/cms"), false);
});
