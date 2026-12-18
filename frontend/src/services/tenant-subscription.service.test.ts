import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

const serviceSource = readFileSync(
  join(process.cwd(), "src/services/tenant-subscription.service.ts"),
  "utf8",
);
const subscriptionPageSource = readFileSync(
  join(
    process.cwd(),
    "src/components/tenant/features/subscription/SubscriptionManagementPage.tsx",
  ),
  "utf8",
);

describe("tenantSubscriptionService contract", () => {
  test("uses relative proxy-backed billing subscription endpoints", () => {
    assert.match(serviceSource, /"\/billing\/subscription"/);
    assert.match(serviceSource, /"\/billing\/subscription\/cancel"/);
    assert.match(
      serviceSource,
      /`\/billing\/subscription\/add-ons\/\$\{slug\}`/,
    );
    assert.match(
      serviceSource,
      /"\/billing\/subscription\/plan-change\/create-order"/,
    );
    assert.match(
      serviceSource,
      /"\/billing\/subscription\/payment-methods\/setup-order"/,
    );
  });

  test("does not expose tenant id or raw card fields in request types", () => {
    assert.doesNotMatch(serviceSource, /tenantId/);
    assert.doesNotMatch(serviceSource, /cardNumber/);
    assert.doesNotMatch(serviceSource, /cvv/i);
  });

  test("plan upgrade options are driven by API duration options", () => {
    assert.match(serviceSource, /durationOptions/);
    assert.match(subscriptionPageSource, /showBillingCycleToggle/);
    assert.match(subscriptionPageSource, /selectedDurationMonths/);
    assert.doesNotMatch(subscriptionPageSource, /Save up to 20%/);
    assert.doesNotMatch(subscriptionPageSource, /Need a custom plan/);
  });

  test("tenant plan cards use API currency and show at most five features", () => {
    assert.match(
      subscriptionPageSource,
      /const billingCurrency = currentSubscription\?\.currency \?\? "INR"/,
    );
    assert.match(subscriptionPageSource, /plan\.features\.slice\(0, 5\)/);
    assert.match(subscriptionPageSource, /formatDurationLabel\(durationMonths\)/);
    assert.doesNotMatch(subscriptionPageSource, /price \* 12/);
  });

  test("subscription overview labels totals by billing cycle", () => {
    assert.match(subscriptionPageSource, /formatBillingCycleDisplay/);
    assert.match(subscriptionPageSource, /Yearly Total/);
    assert.match(subscriptionPageSource, /Quarterly Total/);
    assert.match(subscriptionPageSource, /amountSuffix/);
    assert.match(subscriptionPageSource, /currentSubscription\?\.billingCycle/);
    assert.match(subscriptionPageSource, /billingCycleDisplay\.totalLabel/);
    assert.match(subscriptionPageSource, /billingCycleDisplay\.amountSuffix/);
  });
});
