import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { describe } from "node:test";

import {
  COUNTER_DESCRIPTOR,
  FALLBACK_IDENTITY,
  resolveBrandLogoUrl,
  toBrandIdentity,
} from "./brandIdentity";

describe("the identity the counter wears", () => {
  test("takes the clinic's own name, not the product's", () => {
    const identity = toBrandIdentity({ appName: "Twacha Clinic" });
    assert.equal(identity.appName, "Twacha Clinic");
  });

  // A clinic that set a meta title meant it for the tab; one that did not
  // should still see itself there rather than the product.
  test("falls back from meta title to the clinic's name, not to a constant", () => {
    assert.equal(toBrandIdentity({ appName: "Twacha Clinic" }).metaTitle, "Twacha Clinic");
    assert.equal(
      toBrandIdentity({ appName: "Twacha Clinic", metaTitle: "Twacha Rx" }).metaTitle,
      "Twacha Rx",
    );
  });

  test("a blank field is the same as an absent one", () => {
    assert.equal(toBrandIdentity({ appName: "   " }).appName, FALLBACK_IDENTITY.appName);
    assert.equal(toBrandIdentity({}).appName, FALLBACK_IDENTITY.appName);
    assert.equal(toBrandIdentity(null).appName, FALLBACK_IDENTITY.appName);
  });

  /**
   * The fallback is the product's name. It must never be a customer's: a
   * terminal that cannot reach the branding endpoint should look unbranded,
   * not look like it belongs to somebody else's clinic.
   */
  test("the fallback names the product, never a customer", () => {
    const blob = JSON.stringify(FALLBACK_IDENTITY).toLowerCase();
    for (const customer of ["twacha", "marg"]) {
      assert.ok(!blob.includes(customer), `fallback identity mentions ${customer}`);
    }
  });

  test("keeps a stored upload path, which the proxy rewrites", () => {
    assert.equal(
      resolveBrandLogoUrl("/public/uploads/abc.png"),
      "/public/uploads/abc.png",
    );
    assert.equal(resolveBrandLogoUrl("https://cdn.example/x.png"), "https://cdn.example/x.png");
  });

  // A guessed path renders as a broken image, which looks worse than the mark
  // the app falls back to.
  test("refuses a path it cannot serve rather than guessing one", () => {
    assert.equal(resolveBrandLogoUrl("logo.png"), null);
    assert.equal(resolveBrandLogoUrl("  "), null);
    assert.equal(resolveBrandLogoUrl(null), null);
  });
});

/**
 * The chrome itself, held against the source.
 *
 * This app shipped for months introducing itself as "TWACHA EMR /
 * Multi-Pharmacy Enterprise / v4.2 RBAC", with the tab reading "Twacha
 * Pharmacy ERP" - one customer's name, a tagline nobody wrote, and a version
 * this build does not have. Nothing failed, because nothing was checking.
 *
 * Asserted against the files because the defect is the *presence* of a literal,
 * which no unit of the module above can see.
 */
describe("no tenant's name is typed into the chrome", () => {
  const CHROME = {
    "the sidebar": "../components/Sidebar.tsx",
    "the sign-in screen": "../app/login/page.tsx",
    "the document head": "../app/layout.tsx",
  };

  // Customer names and a competing product's, none of which this app may name.
  const FORBIDDEN = [/\bTWACHA\b/i, /Multi-Pharmacy Enterprise/i, /\bv\d+\.\d+ RBAC\b/i, /\bMarg\b/];

  /**
   * Comments are stripped first, because each of these names is explained in a
   * comment in the very file being checked - the same rule the raw-SQL guard
   * uses, and for the same reason.
   */
  const stripComments = (source: string): string =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

  for (const [label, relative] of Object.entries(CHROME)) {
    const source = stripComments(
      readFileSync(new URL(relative, import.meta.url), "utf8"),
    );

    test(`${label} names no customer`, () => {
      for (const pattern of FORBIDDEN) {
        assert.doesNotMatch(source, pattern, `${label} still contains ${pattern}`);
      }
    });
  }

  test("the descriptor under the wordmark belongs to this app, not the tenant", () => {
    // The branding tagline is the clinic's admin-dashboard strapline; saying it
    // at a dispensing counter would be wrong, so this one stays local.
    assert.ok(COUNTER_DESCRIPTOR.length > 0);
    assert.doesNotMatch(COUNTER_DESCRIPTOR, /twacha|klinivate/i);
  });
});
