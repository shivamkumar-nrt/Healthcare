"""Request validation schemas for plans."""

import math

from app.core.dto import Field, boolean, integer, is_number, number, string, uuid_value
from app.common.guards.auth import is_uuid
from app.modules.plans.entity.plans_entity import HEX, STORAGE


def _optional(*rules, **kwargs) -> Field:
    return Field(*rules, optional=True, **kwargs)


def _list(test):
    return lambda value: all(test(v) for v in (value if isinstance(value, list) else [value]))


def _array(key: str) -> tuple:
    return (lambda v: isinstance(v, list), f"{key} must be an array")


OPTION = {
    "durationMonths": Field(*integer("durationMonths", 1)),
    "pricePerMonth": Field(*number("pricePerMonth", 0, decimals=None)),
}

SHARED = {
    "description": _optional(*string("description", 1000)),
    "type": _optional(*string("type", 30)),
    "isActive": _optional(*boolean("isActive")),
    "assignedTenantId": _optional(*uuid_value("assignedTenantId")),
    "billingCycle": _optional(*string("billingCycle", 20)),
    "basePrice": _optional(*number("basePrice", 0, decimals=None)),
    "usersLimit": _optional(*integer("usersLimit", 0)),
    "branchesLimit": _optional(*integer("branchesLimit", -1)),
    "storageLimitGb": _optional((lambda v: not (is_number(v) and v == 0), STORAGE),
                                *integer("storageLimitGb", -1)),
    "aiCreditsIncluded": _optional(*number("aiCreditsIncluded", 0, decimals=None)),
    "color": _optional((lambda v: isinstance(v, str) and bool(HEX.fullmatch(v)),
                        "color must be a hexadecimal color")),
    "featureIds": _optional(
        (_list(lambda v: isinstance(v, str) and is_uuid(v)),
         "each value in featureIds must be a UUID"), _array("featureIds")),
    "popularFeatures": _optional(
        (_list(lambda v: isinstance(v, str)), "each value in popularFeatures must be a string"),
        _array("popularFeatures")),
    "durationOptions": _optional(
        _array("durationOptions"),
        (lambda v: isinstance(v, (list, dict)),
         "each value in nested property durationOptions must be either object or array"),
        items=OPTION),
    "totalSubscriptions": _optional(*integer("totalSubscriptions", 0)),
    "totalRevenue": _optional(*number("totalRevenue", 0, decimals=None)),
}
CREATE_FIELDS = {"name": Field(*string("name", 120, 2)), **SHARED}
UPDATE_FIELDS = {
    "name": _optional(*string("name", 120, 2)), **SHARED,
    "applyToExistingSubscribers": _optional(*boolean("applyToExistingSubscribers")),
    "removeFromExistingSubscribers": _optional(*boolean("removeFromExistingSubscribers")),
}


def _whole(body):
    """JSON has one number type: 12.0 is the integer 12."""
    if isinstance(body, dict):
        return {k: _whole(v) for k, v in body.items()}
    if isinstance(body, list):
        return [_whole(v) for v in body]
    if isinstance(body, float) and math.isfinite(body) and body.is_integer():
        return int(body)
    return body
