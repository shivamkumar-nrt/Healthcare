"""Request validation schemas for the signup and payment steps."""

import re

from app.core.dto import Field, integer, string, uuid_value
from app.common.pipes.validation import is_email, is_india_phone


def _matches(key: str, pattern: str, message: str) -> tuple:
    return ((lambda v: isinstance(v, str) and bool(re.fullmatch(pattern, v)), message),)


def _text(key: str) -> Field:
    return Field((lambda v: isinstance(v, str), f"{key} must be a string"))


def _sized(key: str, maximum: int, minimum: int, optional: bool = False) -> Field:
    return Field(*string(key, maximum, minimum), optional=optional)


def _optional_plan() -> dict:
    return {
        "planId": Field(*uuid_value("planId"), optional=True),
        "durationMonths": Field(*integer("durationMonths", 1), optional=True),
    }


INITIATE = {
    "facilityName": _sized("facilityName", 120, 2),
    "slug": Field(
        *_matches("slug", "[a-z0-9-]+",
                  "Slug must contain only lowercase letters, numbers, and hyphens."),
        *string("slug", 60, 2),
    ),
    "firstName": _sized("firstName", 80, 1),
    "lastName": _sized("lastName", 80, 1),
    "email": Field((is_email, "email must be an email")),
    "phone": Field((is_india_phone, "phone must be a valid Indian phone number."),
                   *string("phone", 20, 7)),
    "password": _sized("password", 128, 8),
}
VERIFICATION = {"verificationToken": _text("verificationToken")}
VERIFY_EMAIL = {
    **VERIFICATION,
    "code": Field(*_matches("code", r"[0-9]{6}", "Verification code must be 6 digits."),
                  (lambda v: isinstance(v, str), "code must be a string")),
}
TOKEN = {"onboardingToken": _text("onboardingToken")}
SELECT_PLAN = {
    **TOKEN,
    "planId": Field(*uuid_value("planId")),
    "durationMonths": Field(*integer("durationMonths", 1)),
}
COMPLETE = {**TOKEN, "paymentMethod": _sized("paymentMethod", 40, 2)}
CREATE_ORDER = {**TOKEN, **_optional_plan()}
CHECKOUT_STATE = {
    **TOKEN,
    "status": Field(
        *_matches("status", "cancelled|failed",
                  "status must match /^(cancelled|failed)$/ regular expression"),
        (lambda v: isinstance(v, str), "status must be a string"),
    ),
    "reason": Field(*string("reason", 255), optional=True),
}
PAYMENT = {
    "razorpayOrderId": _sized("razorpayOrderId", 120, 5),
    "razorpayPaymentId": _sized("razorpayPaymentId", 120, 5),
    "razorpaySignature": _sized("razorpaySignature", 255, 10),
    "paymentMethod": _sized("paymentMethod", 40, 2, optional=True),
}
VERIFY_PAYMENT = {**TOKEN, **PAYMENT}
TENANT_ORDER = {"paymentMethod": _sized("paymentMethod", 40, 2, optional=True),
                **_optional_plan()}
