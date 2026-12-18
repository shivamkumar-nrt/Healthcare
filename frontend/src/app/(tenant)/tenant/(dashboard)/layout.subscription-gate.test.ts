import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const layoutSource = readFileSync(
  join(process.cwd(), "src/app/(tenant)/tenant/(dashboard)/layout.tsx"),
  "utf8",
);
const adminLayoutSource = readFileSync(
  join(process.cwd(), "src/app/(admin)/admin/(dashboard)/layout.tsx"),
  "utf8",
);
const providersSource = readFileSync(
  join(
    process.cwd(),
    "src/app/(tenant)/tenant/(dashboard)/TenantDashboardClientProviders.tsx",
  ),
  "utf8",
);

test("tenant dashboard server layout renders the shell dynamically", () => {
  assert.match(layoutSource, /export const dynamic = "force-dynamic"/);
  assert.match(
    layoutSource,
    /<TenantDashboardClientProviders>\{children\}<\/TenantDashboardClientProviders>/,
  );
  assert.doesNotMatch(layoutSource, /subscriptionLocked/);
});

test("tenant dashboard server layout makes no throttled session probe", () => {
  // The proxy validates the session for this request and the backend
  // authorizes every API call, so an /auth/me fetch here only consumed the
  // tenant's 100-per-minute rate-limit budget on every page view.
  assert.doesNotMatch(layoutSource, /auth\/me/);
  assert.doesNotMatch(layoutSource, /serverFetch/);
});

test("admin dashboard server layout makes no throttled session probe", () => {
  assert.doesNotMatch(adminLayoutSource, /auth\/me/);
  assert.doesNotMatch(adminLayoutSource, /serverFetch/);
});

test("subscription read-only tenant dashboard pages keep dashboard chrome", () => {
  assert.doesNotMatch(providersSource, /subscriptionLocked \? \(/);
  assert.match(
    providersSource,
    /<TenantDashboardLayout>\{children\}<\/TenantDashboardLayout>/,
  );
});
