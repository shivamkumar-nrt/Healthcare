"""Tenant request validation schemas."""

import re

from app.core.dto import Field, integer, string, uuid_value
from app.common.pipes.validation import is_email
from app.modules.tenants.entity.tenants_entity import SLUG_MESSAGE

SLUG_RULES = (
    (lambda v: isinstance(v, str) and bool(re.fullmatch(r"[a-z0-9-]+", v)), SLUG_MESSAGE),
    *string("slug", 60, 2),
)


def email_rules(key: str) -> tuple:
    return ((is_email, f"{key} must be an email"),)


def fields_for(optional: bool) -> dict:
    make = lambda *rules: Field(*rules, optional=optional)
    return {
        "tenantName": make(*string("tenantName", 120, 2)),
        "slug": make(*SLUG_RULES),
        "planId": make(*uuid_value("planId")),
        "contactName": make(*string("contactName", 120, 2)),
        "contactEmail": make(*email_rules("contactEmail")),
        "contactPhone": make(*string("contactPhone", 20)),
        "billingEmail": make(*email_rules("billingEmail")),
        "industry": make(*string("industry", 80)),
        "country": make(*string("country", 80)),
        "notes": Field(*string("notes", 1000), optional=True),
    }


CREATE_FIELDS = {
    **fields_for(False),
    "subscriptionDurationMonths": Field(*integer("subscriptionDurationMonths", 1)),
    "subscriptionPaymentStatus": Field(
        (lambda v: v in ("paid_manual", "pending_payment"),
         "subscriptionPaymentStatus must be one of the following values: paid_manual,"
         " pending_payment"),
        (lambda v: isinstance(v, str), "subscriptionPaymentStatus must be a string")),
}
UPDATE_FIELDS = {**fields_for(True), "status": Field(*string("status", 20), optional=True)}


def coerce_number(value):
    """@Type(() => Number)."""
    if value is None or isinstance(value, (dict, list)):
        return value
    if isinstance(value, str) and not value.strip():
        return 0
    try:
        number = float(value)
    except (TypeError, ValueError):
        return float("nan")
    return int(number) if number.is_integer() else number


ID_SCHEMA = {"id": Field(*uuid_value("id"))}
SLUG_QUERY = {"slug": Field(*SLUG_RULES)}
OPTIONS_QUERY = {"search": Field(*string("search", 100), optional=True)}
