"""Request validation schemas for subscription add-ons."""

import re

from app.core.dto import Field, boolean, integer, number, string


def _catalog_fields(optional: bool) -> dict:
    make = lambda *rules: Field(*rules, optional=optional)
    return {
        "name": make(*string("name", 120, 2)),
        "description": make(*string("description", 255, 2)),
        "category": make(*string("category", 80, 2)),
        "icon": make(*string("icon", 80, 2)),
        "pricePerMonth": make(*number("pricePerMonth", 0, decimals=None)),
        "billingCycle": Field(*string("billingCycle", 30), optional=True),
        "isActive": Field(*boolean("isActive"), optional=True),
        "sortOrder": Field(*integer("sortOrder", 0), optional=True),
    }


def _kebab(value) -> bool:
    return isinstance(value, str) and bool(re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", value))


CREATE_FIELDS = {
    "slug": Field((_kebab, "slug must be lowercase kebab-case"), *string("slug", 80, 2)),
    **_catalog_fields(False),
}
UPDATE_FIELDS = _catalog_fields(True)
TOGGLE_FIELDS = {
    "enabled": Field(*boolean("enabled")),
    "usageLabel": Field(*string("usageLabel", 120), optional=True),
    "usagePercent": Field(*integer("usagePercent", 0, 100), optional=True),
}
