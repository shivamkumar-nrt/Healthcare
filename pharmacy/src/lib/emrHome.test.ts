import assert from "node:assert/strict";
import test from "node:test";

import { resolveEmrLoginUrl, resolvePasswordChangeUrl, signOutDestination } from "./emrHome";

/**
 * Where signing out leads.
 *
 * A pharmacist signs in on the EMR and is routed straight here, so the door
 * they came in through is the one they have to be put back at. The assertion
 * that matters is the tenant: this terminal and the EMR both read the clinic
 * out of the subdomain, and a sign-out that drops it sends Acme's pharmacist to
 * a sign-in page that belongs to nobody.
 */

const at = (protocol: string, hostname: string) => ({ protocol, hostname });

test("goes back to the EMR sign-in on the same clinic's host", () => {
  assert.equal(
    resolveEmrLoginUrl(at("http:", "acme.localtest.me")),
    "http://acme.localtest.me:3000/login",
  );
});

test("stays on https where the counter is on https", () => {
  assert.equal(
    resolveEmrLoginUrl(at("https:", "acme.klinivate.in")),
    "https://acme.klinivate.in:3000/login",
  );
});

test("works on a bare host, where the EMR resolves its own tenant", () => {
  assert.equal(
    resolveEmrLoginUrl(at("http:", "localhost")),
    "http://localhost:3000/login",
  );
});

// Null, not a guess: a sign-out that lands somewhere wrong is worse than one
// that stays on this app's own login, which the caller falls back to.
test("returns nothing when there is no host to resolve against", () => {
  assert.equal(resolveEmrLoginUrl(null), null);
  assert.equal(resolveEmrLoginUrl(at("http:", "   ")), null);
});

test("an outside pharmacy's staff sign out to this app's own login", () => {
  assert.equal(signOutDestination(true, "http://h:3005/login", "/login"), "/login");
});

test("a hospital pharmacist signs out to the EMR, or here if it cannot be placed", () => {
  assert.equal(signOutDestination(false, "http://h:3005/login", "/login"), "http://h:3005/login");
  assert.equal(signOutDestination(false, null, "/login"), "/login");
});

test("a temporary password is changed on the EMR's page, with the sign-in's token", () => {
  const url = resolvePasswordChangeUrl({ protocol: "http:", hostname: "json.localhost" }, "tok.en", "json");
  assert.ok(url?.startsWith("http://json.localhost:"));
  assert.ok(url?.includes("/force-password-change?challengeToken=tok.en&tenantSlug=json"));
  assert.equal(resolvePasswordChangeUrl({ protocol: "http:", hostname: "json.localhost" }, undefined, "json"), null);
});
