"""Request validation schema for settings/payment-gateway."""

import re

from app.core.dto import Field, boolean, string
from app.common.pipes.validation import is_india_phone


def _optional(*rules) -> Field:
    return Field(*rules, optional=True)


FIELDS = {
    "razorpayEnabled": _optional(*boolean("razorpayEnabled")),
    "razorpayTestMode": _optional(*boolean("razorpayTestMode")),
    "razorpayPublishableKey": _optional(*string("razorpayPublishableKey", 255)),
    "razorpaySecretKey": _optional(*string("razorpaySecretKey", 255)),
    "razorpayWebhookSecret": _optional(*string("razorpayWebhookSecret", 255)),
    "stripeEnabled": _optional(*boolean("stripeEnabled")),
    "stripeTestMode": _optional(*boolean("stripeTestMode")),
    "stripePublishableKey": _optional(*string("stripePublishableKey", 255)),
    "stripeSecretKey": _optional(*string("stripeSecretKey", 255)),
    "stripeWebhookSecret": _optional(*string("stripeWebhookSecret", 255)),
    "defaultCurrency": _optional(
        (lambda v: isinstance(v, str) and bool(re.fullmatch(r"[A-Z]{3}", v)),
         "defaultCurrency must match /^[A-Z]{3}$/ regular expression"),
        *string("defaultCurrency", 3, 3)),
    "statementDescriptor": _optional(*string("statementDescriptor", 22, 1)),
    "supportPhone": _optional(
        (is_india_phone, "supportPhone must be a valid Indian phone number."),
        *string("supportPhone", 40)),
}
