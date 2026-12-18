import assert from "node:assert/strict";
import test from "node:test";

import {
  EXTERNAL_APP_IDS,
  resolveExternalAppUrl,
  resolvePharmacyAppLink,
} from "./external-apps";

/**
 * The tenant has to survive the trip.
 *
 * The counter terminal works out which clinic it is serving from the host it
 * is opened on, so a link that drops the subdomain does not send a pharmacist
 * to a broken page - it sends them to a page with no tenant, or to the wrong
 * one. That is the assertion worth having here.
 */

const at = (protocol: string, hostname: string) => ({ protocol, hostname });

test("keeps the tenant subdomain when placing the terminal on its own port", () => {
  assert.equal(
    resolveExternalAppUrl(
      EXTERNAL_APP_IDS.pharmacyTerminal,
      at("http:", "acme.localtest.me"),
    ),
    "http://acme.localtest.me:3020",
  );
});

test("stays on https where the page is on https", () => {
  assert.equal(
    resolveExternalAppUrl(
      EXTERNAL_APP_IDS.pharmacyTerminal,
      at("https:", "acme.klinivate.in"),
    ),
    "https://acme.klinivate.in:3020",
  );
});

test("works on a bare host, where the terminal resolves its own tenant", () => {
  assert.equal(
    resolveExternalAppUrl(EXTERNAL_APP_IDS.pharmacyTerminal, at("http:", "localhost")),
    "http://localhost:3020",
  );
});

test("mounted under a path on this host, stays on this host and tenant", () => {
  // Relative on purpose: `acme.klinivate.in/pharmacy` for Acme and
  // `beta.klinivate.in/pharmacy` for Beta, from one build.
  for (const hostname of ["acme.klinivate.in", "beta.klinivate.in"]) {
    assert.equal(
      resolveExternalAppUrl(EXTERNAL_APP_IDS.pharmacyTerminal, at("https:", hostname), {
        path: "/pharmacy/",
      }),
      "/pharmacy",
    );
  }
});

test("an explicit origin wins over a path, and a path over the port", () => {
  const location = at("https:", "acme.klinivate.in");
  assert.equal(
    resolveExternalAppUrl(EXTERNAL_APP_IDS.pharmacyTerminal, location, {
      origin: "https://counter.klinivate.in/",
      path: "/pharmacy",
      port: "4000",
    }),
    "https://counter.klinivate.in",
  );
  assert.equal(
    resolveExternalAppUrl(EXTERNAL_APP_IDS.pharmacyTerminal, location, {
      path: "/pharmacy",
      port: "4000",
    }),
    "/pharmacy",
  );
  assert.equal(
    resolveExternalAppUrl(EXTERNAL_APP_IDS.pharmacyTerminal, location, { port: "4000" }),
    "https://acme.klinivate.in:4000",
  );
});

// `//evil.example` is a protocol-relative URL, not a path on this host.
test("ignores a path that would leave the origin, or is not a path", () => {
  const location = at("https:", "acme.klinivate.in");
  for (const path of ["//evil.example/pharmacy", "pharmacy", "  "]) {
    assert.equal(
      resolveExternalAppUrl(EXTERNAL_APP_IDS.pharmacyTerminal, location, { path }),
      "https://acme.klinivate.in:3020",
    );
  }
});

// A tab pointing at an app this build has never heard of must not be drawn.
test("returns nothing for an app it does not know", () => {
  assert.equal(resolveExternalAppUrl("billing-kiosk", at("http:", "acme.klinivate.in")), null);
});

test("returns nothing when there is no host to resolve against", () => {
  assert.equal(resolveExternalAppUrl(EXTERNAL_APP_IDS.pharmacyTerminal, null), null);
  assert.equal(
    resolveExternalAppUrl(EXTERNAL_APP_IDS.pharmacyTerminal, at("http:", "   ")),
    null,
  );
});

// Notification links are written as the terminal sees itself in production.
test("pharmacy links stay on this host where the terminal is mounted at /pharmacy", () => {
  const location = at("https:", "acme.klinivate.in");
  const placement = { path: "/pharmacy" };
  assert.equal(
    resolvePharmacyAppLink("/pharmacy/alerts?type=expiry", location, placement),
    "/pharmacy/alerts?type=expiry",
  );
  assert.equal(resolvePharmacyAppLink("/pharmacy", location, placement), "/pharmacy");
});

test("pharmacy links drop the prefix on the terminal's own port, where it has no base path", () => {
  const location = at("http:", "acme.localtest.me");
  assert.equal(
    resolvePharmacyAppLink("/pharmacy/alerts?type=expiry", location, {}),
    "http://acme.localtest.me:3020/alerts?type=expiry",
  );
  assert.equal(
    resolvePharmacyAppLink("/pharmacy", location, {}),
    "http://acme.localtest.me:3020",
  );
  assert.equal(
    resolvePharmacyAppLink("/pharmacy?tab=1", location, { port: "4000" }),
    "http://acme.localtest.me:4000/?tab=1",
  );
  assert.equal(
    resolvePharmacyAppLink("/pharmacy/inventory", location, {
      origin: "https://counter.klinivate.in/",
    }),
    "https://counter.klinivate.in/inventory",
  );
});

test("pharmacy links fall back to the same-origin path with no host to resolve against", () => {
  assert.equal(
    resolvePharmacyAppLink("/pharmacy/alerts", null, {}),
    "/pharmacy/alerts",
  );
});

test("links that are not the pharmacy terminal's are left to the router", () => {
  const location = at("https:", "acme.klinivate.in");
  for (const url of ["/tenant/dashboard", "/pharmacy-reports", "/pharmacyx/a", "pharmacy/a", ""]) {
    assert.equal(resolvePharmacyAppLink(url, location, { path: "/pharmacy" }), null);
  }
});
