import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { isPlatformHost, isPlatformPublicPath } from "./platform-public-paths";

describe("isPlatformPublicPath", () => {
  test("allows the marketing and directory pages", () => {
    for (const path of [
      "/features",
      "/features/opd-appointments",
      "/pricing",
      "/about",
      "/contact",
      "/security",
      "/hospitals",
      "/hospitals/sunrise-clinic",
      "/doctors",
      "/doctors/asha-mehta-3f2b8c1e-9a4d-4b7e-8f21-0c5d6e7a8b9c",
      "/doctors/",
    ]) {
      assert.equal(isPlatformPublicPath(path), true, path);
    }
  });

  test("keeps admin pages and deeper paths protected", () => {
    for (const path of [
      "/dashboard",
      "/tenants",
      "/settings/branding",
      "/hospitals/a/b",
      "/doctors/../tenants",
      "/features/x/edit",
      "/pricingx",
    ]) {
      assert.equal(isPlatformPublicPath(path), false, path);
    }
  });
});

describe("isPlatformHost", () => {
  test("recognises the platform's own hosts", () => {
    assert.equal(isPlatformHost("localhost:3105", "localtest.me"), true);
    assert.equal(isPlatformHost("localtest.me:3105", "localtest.me"), true);
    assert.equal(isPlatformHost("www.example.com", "example.com"), true);
    assert.equal(isPlatformHost("admin.example.com", "example.com"), true);
  });

  test("treats hospital subdomains as hospital sites", () => {
    assert.equal(isPlatformHost("sunrise.example.com", "example.com"), false);
    assert.equal(isPlatformHost("example.com.evil.test", "example.com"), false);
  });
});
