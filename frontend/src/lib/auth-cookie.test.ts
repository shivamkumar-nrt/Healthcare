import assert from "node:assert/strict";
import test from "node:test";

import {
  getAuthCookieLookupNames,
  getScopedAuthCookieName,
  LEGACY_AUTH_COOKIE_NAME,
  normalizeAuthCookieScope,
  PATIENT_COOKIE_SCOPE,
  resolveAuthCookieStorageScope,
} from "./auth-cookie.ts";

test("normalizes missing and reserved scopes to admin", () => {
  assert.equal(normalizeAuthCookieScope(null), "admin");
  assert.equal(normalizeAuthCookieScope(""), "admin");
  assert.equal(normalizeAuthCookieScope("www"), "admin");
});

test("builds scoped cookie names per tenant or admin scope", () => {
  assert.equal(getScopedAuthCookieName("tenant-a"), "auth_token__tenant-a");
  assert.equal(getScopedAuthCookieName("admin"), "auth_token__admin");
  assert.equal(
    getScopedAuthCookieName(PATIENT_COOKIE_SCOPE),
    "auth_token__patient",
  );
});

test("looks up the current scoped cookie before the legacy shared cookie", () => {
  assert.deepEqual(getAuthCookieLookupNames("tenant-a"), [
    "auth_token__tenant-a",
    LEGACY_AUTH_COOKIE_NAME,
  ]);

  assert.deepEqual(getAuthCookieLookupNames(null), [
    "auth_token__admin",
    LEGACY_AUTH_COOKIE_NAME,
  ]);
});

test("can include the patient-scoped cookie in lookup order for patient routes", () => {
  assert.deepEqual(
    getAuthCookieLookupNames("tenant-a", { includePatientScope: true }),
    ["auth_token__tenant-a", "auth_token__patient", LEGACY_AUTH_COOKIE_NAME],
  );
});

test("can prefer the patient-scoped cookie for patient APIs on tenant hosts", () => {
  assert.deepEqual(
    getAuthCookieLookupNames("tenant-a", {
      includePatientScope: true,
      preferPatientScope: true,
    }),
    ["auth_token__patient", "auth_token__tenant-a", LEGACY_AUTH_COOKIE_NAME],
  );
});

test("stores tenant staff sessions under the tenant slug even when login starts on admin host", () => {
  assert.equal(
    resolveAuthCookieStorageScope({
      detectedSubdomain: null,
      userType: "TENANT",
      tenantSlug: "tenant-a",
    }),
    "tenant-a",
  );
});

test("stores admin sessions under the admin scope", () => {
  assert.equal(
    resolveAuthCookieStorageScope({
      detectedSubdomain: "tenant-a",
      userType: "ADMIN",
      tenantSlug: null,
    }),
    "admin",
  );
});

test("stores patient sessions under the dedicated patient scope", () => {
  assert.equal(
    resolveAuthCookieStorageScope({
      detectedSubdomain: "tenant-a",
      userType: "PATIENT",
      tenantSlug: null,
    }),
    "patient",
  );

  assert.equal(
    resolveAuthCookieStorageScope({
      detectedSubdomain: null,
      userType: null,
      tenantSlug: null,
    }),
    "admin",
  );
});
