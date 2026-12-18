import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { navigateAfterSignIn } from "./auth-redirect.ts";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

test("a completed sign-in loads the page afresh, so permissions are re-read", () => {
  const assigned: string[] = [];
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { location: { assign: (url: string) => assigned.push(url) } },
  });

  navigateAfterSignIn("http://apollo.localtest.me:3000/dashboard/overview");

  assert.deepEqual(assigned, [
    "http://apollo.localtest.me:3000/dashboard/overview",
  ]);
});

for (const page of [
  "Login",
  "OtpVerification",
  "AuthenticatorSetup",
  "ForcePasswordChange",
]) {
  test(`${page} sends a signed-in user on with a full page load`, () => {
    const source = read(`../components/admin/pages/auth/${page}.tsx`);
    assert.match(source, /navigateAfterSignIn\(redirectUrl\)/);
    assert.doesNotMatch(
      source,
      /Routes\.DashboardOverview,\s*[^)]*\);\s*navigateClient\(/,
    );
  });
}

test("the payment gate opens the dashboard with a full page load once active", () => {
  const source = read(
    "../components/tenant/features/billing/PendingPaymentGatePage.tsx",
  );
  assert.match(source, /window\.location\.replace\(Routes\.DashboardOverview\)/);
  assert.doesNotMatch(source, /router\.replace\(Routes\.DashboardOverview\)/);
});
