"""Storefront request validation schemas."""

import re

from app.core import dto
from app.core.jsnum import to_number

# @IsUUID() of validator 13: a version and variant, or the nil or max UUID.
_UUID = re.compile(
    r"[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
    r"|0{8}-0{4}-0{4}-0{4}-0{12}|f{8}-f{4}-f{4}-f{4}-f{12}", re.IGNORECASE)


def _is_uuid(value) -> bool:
    return isinstance(value, str) and bool(_UUID.fullmatch(value))


def _uuid(name: str) -> tuple:
    return ((_is_uuid, f"{name} must be a UUID"),)


def _listed_ids() -> tuple:
    def each(value):
        return all(_is_uuid(v) for v in (value if isinstance(value, list) else [value]))

    return (
        (each, "each value in medicineIds must be a UUID"),
        (lambda v: isinstance(v, list) and len(v) <= 200,
         "medicineIds must contain no more than 200 elements"),
        (lambda v: isinstance(v, list) and len(v) >= 1,
         "medicineIds must contain at least 1 elements"),
        (lambda v: isinstance(v, list), "medicineIds must be an array"),
    )


SETTINGS = {
    "enabled": dto.Field(*dto.boolean("enabled")),
    "fulfilmentBranchId": dto.Field(*_uuid("fulfilmentBranchId"), optional=True),
    "fulfilmentPharmacyId": dto.Field(*_uuid("fulfilmentPharmacyId"), optional=True),
    "deliveryCharge": dto.Field(*dto.number("deliveryCharge", 0, 100000)),
    "freeDeliveryAbove": dto.Field(*dto.number("freeDeliveryAbove", 0, 10000000), optional=True),
    "minOrderValue": dto.Field(*dto.number("minOrderValue", 0, 10000000)),
    "serviceablePincodes": dto.Field(*dto.string_list("serviceablePincodes", 500, 12)),
    "allowPickup": dto.Field(*dto.boolean("allowPickup")),
    "allowHomeDelivery": dto.Field(*dto.boolean("allowHomeDelivery")),
    "holdHours": dto.Field(*dto.integer("holdHours", 1, 720)),
    "notes": dto.Field(*dto.string("notes", 1000), optional=True),
}
LISTING = {
    "medicineIds": dto.Field(*_listed_ids()),
    "listed": dto.Field(*dto.boolean("listed")),
}
_LINE = {
    "medicineId": dto.Field(*_uuid("medicineId")),
    "qty": dto.Field(*dto.integer("qty", 1, 50)),
}


def order_fields(body) -> dict:
    """address and pincode are checked only for a delivery (@ValidateIf)."""
    maximum, is_array, nested = dto.object_list("items", 25)
    delivery = isinstance(body, dict) and body.get("fulfilment") == "delivery"
    pincode = (
        (lambda v: isinstance(v, str) and bool(re.fullmatch(r"[1-9][0-9]{5}", v)),
         "pincode must be a 6-digit PIN code"),
        (lambda v: isinstance(v, str), "pincode must be a string"),
    )
    return {
        "items": dto.Field(
            maximum,
            (lambda v: isinstance(v, list) and len(v) >= 1,
             "items must contain at least 1 elements"),
            is_array, nested, items=_LINE),
        "fulfilment": dto.Field(*dto.one_of("fulfilment", ("pickup", "delivery"))),
        "address": dto.Field(*dto.string("address", 500)) if delivery
        else dto.Field(optional=True),
        "pincode": dto.Field(*pincode) if delivery else dto.Field(optional=True),
        "notes": dto.Field(*dto.string("notes", 300), optional=True),
    }


def numbers(body, *names: str):
    """@Type(() => Number)."""
    if not isinstance(body, dict):
        return body
    return {**body, **{n: to_number(body[n]) for n in names if n in body}}
