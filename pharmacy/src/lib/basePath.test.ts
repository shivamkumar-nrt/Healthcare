import assert from "node:assert/strict";
import test from "node:test";

import { joinBasePath, normalizeBasePath, stripBasePathFrom } from "./basePath";

/**
 * Mounted under `/pharmacy` on the EMR's host, every hand-built URL has to carry
 * the prefix. One that drops it does not fail loudly: `/api/v1/...` lands on the
 * EMR's own proxy and `/login` on the EMR's sign-in page, which look like they
 * work until the terminal's own session and upload handling is needed.
 */

test("accepts an empty base path and a single or nested segment", () => {
  assert.equal(normalizeBasePath(undefined), "");
  assert.equal(normalizeBasePath("  "), "");
  assert.equal(normalizeBasePath("/pharmacy"), "/pharmacy");
  assert.equal(normalizeBasePath("/pharmacy/"), "/pharmacy");
  assert.equal(normalizeBasePath("/apps/pharmacy"), "/apps/pharmacy");
});

test("refuses a base path Next would reject or that is not a path at all", () => {
  assert.throws(() => normalizeBasePath("pharmacy"));
  assert.throws(() => normalizeBasePath("https://xml.siliconbricks.in/pharmacy"));
  assert.throws(() => normalizeBasePath("//evil.example"));
  assert.throws(() => normalizeBasePath("/phar macy"));
});

test("prefixes app paths, including the API and the root", () => {
  assert.equal(joinBasePath("/pharmacy", "/api/v1/auth/me"), "/pharmacy/api/v1/auth/me");
  assert.equal(joinBasePath("/pharmacy", "/login?next=%2Fpos"), "/pharmacy/login?next=%2Fpos");
  assert.equal(joinBasePath("/pharmacy", "/"), "/pharmacy");
  assert.equal(joinBasePath("/pharmacy", "public/uploads/logo.png"), "/pharmacy/public/uploads/logo.png");
});

test("leaves paths alone when the app owns the root", () => {
  assert.equal(joinBasePath("", "/api/v1/auth/me"), "/api/v1/auth/me");
  assert.equal(joinBasePath("", "/"), "/");
});

test("recovers the app path from a browser pathname, and only inside the app", () => {
  assert.equal(stripBasePathFrom("/pharmacy", "/pharmacy/pos"), "/pos");
  assert.equal(stripBasePathFrom("/pharmacy", "/pharmacy"), "/");
  assert.equal(stripBasePathFrom("/pharmacy", "/pharmacyish/pos"), null);
  assert.equal(stripBasePathFrom("/pharmacy", "/opd/queue"), null);
  assert.equal(stripBasePathFrom("", "/pos"), "/pos");
});
