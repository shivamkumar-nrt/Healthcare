export type PaymentGatewayWebhook = "razorpay" | "stripe";

const RAZORPAY_WEBHOOK_PATH = "/api/v1/onboarding/payment/webhook/razorpay";

function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, "");
}

export function buildPaymentGatewayWebhookUrl(
  gateway: PaymentGatewayWebhook,
  origin: string,
): string | null {
  const normalizedOrigin = normalizeOrigin(origin);
  if (!normalizedOrigin) {
    return null;
  }

  if (gateway === "razorpay") {
    return `${normalizedOrigin}${RAZORPAY_WEBHOOK_PATH}`;
  }

  return null;
}
