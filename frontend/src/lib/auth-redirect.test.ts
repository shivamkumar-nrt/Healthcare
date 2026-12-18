import assert from "node:assert/strict";
import test from "node:test";

import {
  buildTenantAwareRedirect,
  resolveTenantSlug,
} from "./auth-redirect.ts";

function setWindowLocation(url: string) {
  const parsed = new URL(url);
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      location: {
        host: parsed.host,
        hostname: parsed.hostname,
        port: parsed.port,
        protocol: parsed.protocol,
      },
    },
  });
}

test("sends a user to their own clinic host and nothing else", () => {
  process.env.NEXT_PUBLIC_ROOT_DOMAIN = "localtest.me";
  setWindowLocation("http://admin.localtest.me:3000/login");

  assert.equal(
    buildTenantAwareRedirect("/dashboard/overview", "apollo"),
    "http://apollo.localtest.me:3000/dashboard/overview",
  );
});
