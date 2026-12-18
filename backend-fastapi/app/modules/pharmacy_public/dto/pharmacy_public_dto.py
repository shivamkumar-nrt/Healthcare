"""Request validation schema for the public refill link."""

import re

from app.core.dto import Field

MOBILE = re.compile(r"^(\+?91)?[6-9]\d{9}$")
DELIVERY = {
    "address": Field(
        (lambda v: isinstance(v, str) and len(v) <= 500,
         "address must be shorter than or equal to 500 characters"),
        (lambda v: isinstance(v, str) and len(v) >= 8, "Enter the full delivery address."),
        (lambda v: isinstance(v, str), "address must be a string")),
    "mobile": Field(
        (lambda v: isinstance(v, str) and bool(MOBILE.search(v)),
         "Enter a 10-digit Indian mobile number."),
        (lambda v: isinstance(v, str), "mobile must be a string")),
}
