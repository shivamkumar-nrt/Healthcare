import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const source = readFileSync(
  join(
    process.cwd(),
    "src/components/tenant/dashboard/shell/TenantDashboardLayout.tsx",
  ),
  "utf8",
);

test("unsubscribed tenant users remain in dashboard read-only mode", () => {
  assert.match(source, /subscriptionReadOnlyMode/);
  assert.match(
    source,
    /user\?\.userType === "TENANT" && subscriptionActive === null/,
  );
  assert.doesNotMatch(source, /isSubscriptionLocked/);
  assert.doesNotMatch(source, /subscriptionPurchasePath/);
  assert.match(
    source,
    /isLoading \|\|[\s\S]*permissionsLoading \|\|[\s\S]*isSubscriptionEntitlementResolving/,
  );
});

test("subscription read-only mode shows banner and wraps page content", () => {
  assert.match(source, /<SubscriptionPausedPanel \/>/);
  assert.match(
    source,
    /<SubscriptionReadOnlyBoundary enabled=\{subscriptionReadOnlyMode\}>/,
  );
  assert.match(source, /\{children\}/);
});
