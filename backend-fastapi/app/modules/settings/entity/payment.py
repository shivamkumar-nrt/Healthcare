"""Payment gateway setting constants."""

TABLE = "payment_gateway_settings"
# column -> the flag the reply carries instead of the value
SECRETS = {"razorpaySecretKey": "razorpaySecretConfigured",
           "razorpayWebhookSecret": "razorpayWebhookSecretConfigured",
           "stripeSecretKey": "stripeSecretConfigured",
           "stripeWebhookSecret": "stripeWebhookSecretConfigured"}
KEYS = ("razorpayPublishableKey", "stripePublishableKey", *SECRETS)
