import assert from "node:assert/strict";
import test from "node:test";

import { buildPaymentGatewayWebhookUrl } from "./payment-gateway-webhook-url.ts";

test("buildPaymentGatewayWebhookUrl returns the real Razorpay onboarding webhook URL", () => {
  assert.equal(
    buildPaymentGatewayWebhookUrl("razorpay", "https://tenant.klinivate.com/"),
    "https://tenant.klinivate.com/api/v1/onboarding/payment/webhook/razorpay",
  );
});

test("buildPaymentGatewayWebhookUrl returns null when origin is missing", () => {
  assert.equal(buildPaymentGatewayWebhookUrl("razorpay", "   "), null);
});

test("buildPaymentGatewayWebhookUrl does not invent a Stripe endpoint", () => {
  assert.equal(
    buildPaymentGatewayWebhookUrl("stripe", "https://tenant.klinivate.com"),
    null,
  );
});
