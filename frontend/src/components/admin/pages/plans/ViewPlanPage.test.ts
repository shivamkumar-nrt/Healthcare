import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

const viewPlanSource = readFileSync(
  join(process.cwd(), "src/components/admin/pages/plans/ViewPlanPage.tsx"),
  "utf8",
);
const subscriptionsServiceSource = readFileSync(
  join(process.cwd(), "src/services/subscriptions.service.ts"),
  "utf8",
);

describe("admin plan detail subscribers", () => {
  test("loads subscribers through the subscriptions API filtered by plan id", () => {
    assert.match(viewPlanSource, /subscriptionsService\.getSubscriptions/);
    assert.match(viewPlanSource, /\{ planId: id \}/);
    assert.match(subscriptionsServiceSource, /filter\.planId/);
  });

  test("renders subscription rows in the existing subscribers table", () => {
    assert.match(viewPlanSource, /subscribers\.map/);
    assert.match(viewPlanSource, /subscription\.tenantName/);
    assert.match(viewPlanSource, /`\/subscriptions\/\$\{subscription\.id\}`/);
  });
});

test("plan form makes storage an explicit choice and sends the assigned tenant", () => {
  const source = readFileSync(
    join(process.cwd(), "src/components/admin/pages/plans/CreatePlanPage.tsx"),
    "utf8",
  );

  assert.doesNotMatch(source, /storageLimitGb: "-1"/);
  // New plans start with Unlimited off, so an empty field is an error.
  assert.match(source, /storageUnlimited: false/);
  assert.match(source, /resolveStorageLimit\(\s*formData\.storageUnlimited,/);
  assert.match(source, /Unlimited storage/);
  assert.match(source, /assignedTenantId: formData\.type === "custom" \? formData\.tenantId : null/);
});

test("plan details name the tenant a custom plan is assigned to", () => {
  assert.match(viewPlanSource, /Assigned to \{plan\.tenantName \?\? "no tenant"\}/);
});
