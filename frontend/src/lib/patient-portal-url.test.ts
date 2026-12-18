import assert from "node:assert/strict";
import test from "node:test";

import {
  buildPatientPortalLoginUrl,
  resolveTenantSlugFromHost,
} from "./patient-portal-url.ts";

test("resolves a tenant slug from a tenant public host", () => {
  assert.equal(
    resolveTenantSlugFromHost(
      "gojo-taro-hospital.localtest.me:3443",
      "localtest.me",
    ),
    "gojo-taro-hospital",
  );
});

test("ignores reserved or root-level hosts when resolving tenant slugs", () => {
  assert.equal(
    resolveTenantSlugFromHost("patient.localtest.me", "localtest.me"),
    null,
  );
  assert.equal(resolveTenantSlugFromHost("localtest.me", "localtest.me"), null);
});

test("builds the global patient login url with tenant context", () => {
  assert.equal(
    buildPatientPortalLoginUrl({
      protocol: "https:",
      port: "3443",
      rootDomain: "localtest.me",
      tenantSlug: "gojo-taro-hospital",
      next: "/",
    }),
    "https://patient.localtest.me:3443/login?tenantSlug=gojo-taro-hospital&next=%2F",
  );
});

test("omits explicit ports for non-local production-style patient login urls", () => {
  assert.equal(
    buildPatientPortalLoginUrl({
      protocol: "https:",
      port: "3005",
      rootDomain: "siliconbricks.in",
      tenantSlug: "test",
      next: "/",
      forceLogin: true,
    }),
    "https://patient.siliconbricks.in/login?tenantSlug=test&next=%2F&forceLogin=1",
  );
});
