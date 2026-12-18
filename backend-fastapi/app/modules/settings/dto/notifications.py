"""Request validation schemas for settings/notifications."""

from app.core.dto import Field, boolean, integer, one_of, string
from app.core.urls import is_url
from app.common.pipes.validation import is_email
from app.modules.settings.entity.notifications import TEST_CHANNELS


def _strings(key: str, maximum: int, optional: bool = False) -> Field:
    return Field(*string(key, maximum), optional=optional)


def _choice(key: str, *values: str) -> Field:
    return Field(*one_of(key, values))


def _url(key: str, **options) -> Field:
    return Field((lambda v: is_url(v, require_tld=False, **options),
                  f"{key} must be a URL address"))


def _nested_fields(body: dict) -> dict:
    def section(name):
        value = body.get(name)
        return value if isinstance(value, dict) else {}

    email = {
        "smtpHost": _strings("smtpHost", 255),
        "smtpPort": Field(*integer("smtpPort", 1, 65535)),
        "username": _strings("username", 320),
        "encryption": _choice("encryption", "none", "ssl", "tls"),
        "password": _strings("password", 500, True),
        "fromName": _strings("fromName", 200),
        "fromEmail": Field((is_email, "fromEmail must be an email")),
        "digestFrequency": _choice("digestFrequency", "realtime", "hourly", "daily", "weekly"),
    }
    whatsapp = {
        "provider": _choice("provider", "meta"),
        "businessPhoneNumber": _strings("businessPhoneNumber", 40),
        "phoneNumberId": _strings("phoneNumberId", 255),
        "accessToken": _strings("accessToken", 1000, True),
        "businessAccountId": _strings("businessAccountId", 255),
        "webhookVerifyToken": _strings("webhookVerifyToken", 500, True),
        "webhookUrl": _url("webhookUrl"),
    }
    webhook = {
        "url": _url("url", protocols=("http", "https")),
        "description": _strings("description", 200),
        "timeoutSeconds": Field(*integer("timeoutSeconds", 1, 30)),
        "signingSecret": _strings("signingSecret", 1000, True),
    }
    # An empty string skips the address checks (ValidateIf).
    if section("email").get("fromEmail") == "":
        email["fromEmail"] = Field()
    if section("whatsapp").get("webhookUrl") == "":
        whatsapp["webhookUrl"] = Field()
    if section("webhook").get("url") == "":
        webhook["url"] = Field()
    return {
        "email": email,
        "sms": {
            "provider": _choice("provider", "twilio", "msg91", "textlocal"),
            "accountSid": _strings("accountSid", 255),
            "authToken": _strings("authToken", 500, True),
            "senderNumber": _strings("senderNumber", 40),
            "senderId": _strings("senderId", 20),
            "dltTemplatePrefix": _strings("dltTemplatePrefix", 80),
        },
        "whatsapp": whatsapp,
        "inApp": {
            "autoDismissAfter": _choice("autoDismissAfter", "3", "5", "10", "never"),
            "sound": _choice("sound", "none", "default", "chime", "bell"),
            "maxVisibleNotifications": _choice("maxVisibleNotifications", "3", "5", "10"),
            "notificationRetention": _choice("notificationRetention", "7", "30", "90", "365"),
        },
        "push": {
            "fcmProjectId": _strings("fcmProjectId", 255),
            "serverKey": _strings("serverKey", 1000, True),
            "serviceAccountJson": Field(
                (lambda v: isinstance(v, str), "serviceAccountJson must be a string"),
                optional=True),
        },
        "webhook": webhook,
    }


def update_fields(body) -> dict:
    body = body if isinstance(body, dict) else {}
    fields = {
        "channelEnabled": Field((lambda v: isinstance(v, dict), "channelEnabled must be an object")),
        "enforceToAllBranches": Field(*boolean("enforceToAllBranches")),
        "eventMatrix": Field((lambda v: isinstance(v, dict), "eventMatrix must be an object")),
    }
    for name, items in _nested_fields(body).items():
        # A section left out passes validation (and fails later, as in NestJS).
        fields[name] = Field(
            (lambda v: isinstance(v, (dict, list)),
             f"nested property {name} must be either object or array"),
            optional=name not in body, items=items)
    return fields


TEST_FIELDS = {
    "channel": Field(*one_of("channel", TEST_CHANNELS)),
    "recipient": Field(*string("recipient", 320), optional=True),
}
