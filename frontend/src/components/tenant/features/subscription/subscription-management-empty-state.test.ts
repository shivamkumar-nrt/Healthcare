import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const source = readFileSync(
  join(
    process.cwd(),
    "src/components/tenant/features/subscription/SubscriptionManagementPage.tsx",
  ),
  "utf8",
);

test("no active subscription state renders purchase plan options", () => {
  assert.match(source, /if \(!currentSubscription\)/);
  assert.match(source, /Purchase a plan to unlock dashboard access\./);
  assert.match(source, /renderPlanCards\("purchase"\)/);
  assert.match(source, /Choose Plan/);
  assert.match(source, /Review/);
  assert.match(source, /Payment/);
  assert.match(source, /Purchase Plan/);
  assert.match(source, /Choose Billing Duration/);
  assert.match(source, /Proceed to Payment/);
  assert.doesNotMatch(source, /API Calls/);
});
