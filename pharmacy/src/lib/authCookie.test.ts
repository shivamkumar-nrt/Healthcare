import assert from "node:assert/strict";
import test, { describe } from "node:test";

import {
  buildClearedAuthCookieHeaders,
  getAuthCookieLookupNames,
  getScopedAuthCookieName,
  resolveAuthCookieStorageScope,
  shouldEndSessionOnUnauthorized,
} from "./authCookie";

/**
 * The session this app shares with the EMR.
 *
 * Both are served from the same host, so they read and write the same cookie —
 * which is what lets a pharmacist walk from the consulting room to the counter
 * already signed in. The cost of that convenience is that anything this app
 * does to the cookie happens to the EMR too, and the tests below are mostly
 * about not doing it lightly.
 */

describe("which 401 ends the session", () => {
  const probe = "/api/v1/auth/me";

  test("the session probe does, when a token was actually presented", () => {
    assert.equal(
      shouldEndSessionOnUnauthorized({ pathname: probe, hasToken: true }),
      true,
    );
  });

  /*
   * The defect this exists to prevent. The counter asks for something the
   * operator's role does not hold, the API says 401, and clearing the cookie
   * on that answer signs them out of the EMR they were working in — a screen
   * they were not even looking at.
   */
  test("an ordinary endpoint does not", () => {
    for (const pathname of [
      "/api/v1/pharmacy/reports/margin",
      "/api/v1/pharmacy/accounting/ledgers",
      "/api/v1/pharmacy/queue/stream",
      "/api/v1/patients",
    ]) {
      assert.equal(
        shouldEndSessionOnUnauthorized({ pathname, hasToken: true }),
        false,
        `${pathname} must not be allowed to end the session`,
      );
    }
  });

  test("a request that carried no token has no session to end", () => {
    assert.equal(
      shouldEndSessionOnUnauthorized({ pathname: probe, hasToken: false }),
      false,
    );
  });

  // A path that merely mentions the probe is not the probe.
  test("only the probe itself counts, not a path that looks like it", () => {
    assert.equal(
      shouldEndSessionOnUnauthorized({
        pathname: "/api/v1/auth/me/devices",
        hasToken: true,
      }),
      false,
    );
  });
});

/**
 * Cookie naming, which has to stay byte-for-byte what the EMR writes.
 *
 * If these drift, nothing throws: the terminal simply stops seeing a session
 * that is plainly there, and asks a signed-in pharmacist to sign in again.
 */
describe("the cookie the two apps share", () => {
  test("a tenant session is filed under its own tenant", () => {
    assert.equal(
      resolveAuthCookieStorageScope({
        detectedSubdomain: "xml",
        userType: "TENANT",
        tenantSlug: "xml",
      }),
      "xml",
    );
    assert.equal(getScopedAuthCookieName("xml"), "auth_token__xml");
  });

  // Signing in to the wrong clinic must not overwrite the right one's session.
  test("a tenant session follows the token's tenant, not the host", () => {
    assert.equal(
      resolveAuthCookieStorageScope({
        detectedSubdomain: "xml",
        userType: "TENANT",
        tenantSlug: "acme",
      }),
      "acme",
    );
  });

  test("a platform admin is filed under admin, whatever host they are on", () => {
    assert.equal(
      resolveAuthCookieStorageScope({
        detectedSubdomain: "xml",
        userType: "ADMIN",
        tenantSlug: "xml",
      }),
      "admin",
    );
  });

  // The counter machine is usually bookmarked on a bare host.
  test("no subdomain falls back to the admin scope", () => {
    assert.equal(
      resolveAuthCookieStorageScope({
        detectedSubdomain: null,
        userType: null,
        tenantSlug: null,
      }),
      "admin",
    );
  });

  test("the legacy unscoped name stays readable, and is tried last", () => {
    assert.deepEqual(getAuthCookieLookupNames("xml"), [
      "auth_token__xml",
      "auth_token",
    ]);
  });
});

/**
 * Deleting the session, which for a long time deleted nothing.
 *
 * Both apps write this cookie on the same host but not the same way: this one
 * adds a `Domain` where it can, the EMR writes it host-only. A `Domain=`
 * deletion does not touch a host-only cookie, so the two variants are not
 * alternatives — both have to be sent, every time.
 *
 * The original code set them through `NextResponse.cookies`, which keys by
 * cookie name, so the second overwrote the first and only the domain variant
 * ever went out. Logout returned 200 and the operator stayed signed in.
 */
describe("clearing the session cookie", () => {
  const headers = buildClearedAuthCookieHeaders({
    scope: "xml",
    cookieDomain: "localtest.me",
    secure: false,
  });

  test("sends a host-only deletion as well as a domain one", () => {
    const forScoped = headers.filter((h) => h.startsWith("auth_token__xml="));

    assert.equal(forScoped.length, 2, `expected two, got ${forScoped.join(" | ")}`);
    assert.ok(
      forScoped.some((h) => !h.includes("Domain=")),
      "the host-only deletion is missing — the EMR's cookie survives logout",
    );
    assert.ok(forScoped.some((h) => h.includes("Domain=localtest.me")));
  });

  test("clears the legacy unscoped name too", () => {
    assert.ok(headers.some((h) => h.startsWith("auth_token=")));
  });

  test("every deletion expires immediately and covers the whole site", () => {
    for (const header of headers) {
      assert.match(header, /Max-Age=0/);
      assert.match(header, /Path=\//);
      assert.match(header, /HttpOnly/);
    }
  });

  // Nothing to delete on the domain when the host cannot carry one.
  test("a host-only deployment gets host-only deletions", () => {
    const hostOnly = buildClearedAuthCookieHeaders({
      scope: "xml",
      secure: false,
    });

    assert.equal(hostOnly.length, 2);
    assert.ok(hostOnly.every((h) => !h.includes("Domain=")));
  });

  test("marks the cookie Secure only where the site is", () => {
    assert.ok(headers.every((h) => !h.includes("Secure")));
    const production = buildClearedAuthCookieHeaders({
      scope: "xml",
      cookieDomain: "klinivate.in",
      secure: true,
    });
    assert.ok(production.every((h) => h.includes("Secure")));
  });
});
