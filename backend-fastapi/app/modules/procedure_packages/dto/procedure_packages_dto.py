"""Procedure packages request validation schemas."""

from app.core.dto import (
    Field,
    boolean,
    integer,
    number,
    string,
    uuid_list,
    uuid_value,
)

_all_uuids, _at_most, _is_array = uuid_list("procedureIds", 100)
NUMERIC = ("roomCharges", "packagePrice", "gstPercent", "validityDays")

FIELDS = {
    "code": Field(*string("code", 40, 2)),
    "name": Field(*string("name", 160, 2)),
    "departmentId": Field(*uuid_value("departmentId"), optional=True),
    "description": Field(*string("description", 3000), optional=True),
    "procedureIds": Field(
        _all_uuids,
        (lambda v: isinstance(v, list) and len(v) == len({str(i) for i in v}),
         "All procedureIds's elements must be unique"),
        _at_most,
        (lambda v: isinstance(v, list) and len(v) >= 1,
         "procedureIds must contain at least 1 elements"),
        _is_array,
    ),
    "roomCharges": Field(*number("roomCharges", 0, decimals=None)),
    "packagePrice": Field(*number("packagePrice", 0, decimals=None)),
    "gstPercent": Field(*number("gstPercent", 0, 100, decimals=None), optional=True),
    "taxRateId": Field(*uuid_value("taxRateId"), optional=True),
    "validityDays": Field(*integer("validityDays", 1)),
    "isActive": Field(*boolean("isActive"), optional=True),
}
BRANCH = {"branchId": Field(*uuid_value("branchId"))}
STATUS_FIELDS = {"isActive": Field(*boolean("isActive"))}
