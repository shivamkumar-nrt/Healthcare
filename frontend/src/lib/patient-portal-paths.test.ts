import assert from "node:assert/strict";
import test from "node:test";

import {
  isKnownPatientPortalPath,
  normalizePatientPortalPath,
  patientPortalRoutes,
  toLegacyPatientPortalPath,
} from "./patient-portal-paths.ts";

test("normalizes legacy patient portal paths to clean host paths", () => {
  assert.equal(
    normalizePatientPortalPath("/patient/login?tenantSlug=gojo"),
    "/login?tenantSlug=gojo",
  );
  assert.equal(
    normalizePatientPortalPath("/patient"),
    patientPortalRoutes.home,
  );
});

test("recognizes clean patient portal routes and blocks unknown paths", () => {
  assert.equal(isKnownPatientPortalPath("/appointments/apt-1"), true);
  assert.equal(isKnownPatientPortalPath("/dashboard/overview"), false);
});

test("maps clean patient host paths back to the internal legacy app paths", () => {
  assert.equal(
    toLegacyPatientPortalPath("/appointments/apt-1?tenantSlug=gojo"),
    "/patient/appointments/apt-1?tenantSlug=gojo",
  );
  assert.equal(toLegacyPatientPortalPath("/"), "/patient");
});
