"""Notification setting constants."""

TABLE = "notification_settings"
CHANNELS = ("email", "sms", "whatsapp", "in_app", "push", "webhook")
TEST_CHANNELS = ("email", "sms", "whatsapp", "push", "webhook")
SECRET_FLAGS = {
    "emailPassword": "emailPasswordConfigured",
    "smsAuthToken": "smsAuthTokenConfigured",
    "whatsappAccessToken": "whatsappAccessTokenConfigured",
    "whatsappWebhookVerifyToken": "whatsappWebhookVerifyTokenConfigured",
    "pushServerKey": "pushServerKeyConfigured",
    "pushServiceAccountJson": "pushServiceAccountJsonConfigured",
    "webhookSigningSecret": "webhookSigningSecretConfigured",
}
# request object -> (field that is a secret, the column it is stored in)
GROUPS = {
    "email": {"password": "emailPassword"},
    "sms": {"authToken": "smsAuthToken"},
    "whatsapp": {"accessToken": "whatsappAccessToken",
                 "webhookVerifyToken": "whatsappWebhookVerifyToken"},
    "inApp": {},
    "push": {"serverKey": "pushServerKey", "serviceAccountJson": "pushServiceAccountJson"},
    "webhook": {"signingSecret": "webhookSigningSecret"},
}

DELIVERY_KEYS = ("eventId", "entityType", "entityId", "status", "attemptCount", "maxAttempts")
