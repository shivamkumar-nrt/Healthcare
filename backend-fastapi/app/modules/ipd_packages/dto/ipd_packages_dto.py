"""Request validation schemas for IPD packages."""

from app.core.dto import Field, boolean, number, string, uuid_value
from app.modules.ipd_packages.entity.ipd_packages_entity import MAX_DAYS

COVERABLE = ("Bed", "DoctorVisit", "Nursing", "Procedure", "Lab", "Radiology", "Pharmacy",
             "Consumable", "Other")


def _each_coverable(value) -> bool:
    return all(v in COVERABLE for v in (value if isinstance(value, list) else [value]))


def _size(value, low: int, high: int) -> bool:
    return isinstance(value, list) and low <= len(value) <= high


UPSERT_FIELDS = {
    "id": Field(*uuid_value("id"), optional=True),
    "code": Field(*string("code", 30, 2)),
    "name": Field(*string("name", 150, 3)),
    "description": Field(*string("description", 1000), optional=True),
    "price": Field(*number("price", 1, 100000000)),
    "gstPercent": Field(*number("gstPercent", 0, 100), optional=True),
    "includedDays": Field(
        (lambda v: isinstance(v, float) and v <= MAX_DAYS,
         f"includedDays must not be greater than {MAX_DAYS}"),
        (lambda v: isinstance(v, float) and v >= 1, "includedDays must not be less than 1"),
        (lambda v: isinstance(v, float) and v.is_integer(),
         "includedDays must be an integer number"),
        optional=True),
    "includedChargeTypes": Field(
        (_each_coverable, "each value in includedChargeTypes must be one of the following values: "
                          + ", ".join(COVERABLE)),
        (lambda v: isinstance(v, list) and len(v) <= len(COVERABLE),
         f"includedChargeTypes must contain no more than {len(COVERABLE)} elements"),
        (lambda v: _size(v, 1, 10**9), "includedChargeTypes must contain at least 1 elements"),
        (lambda v: isinstance(v, list), "includedChargeTypes must be an array")),
    "branchId": Field(*uuid_value("branchId"), optional=True),
    "isActive": Field(*boolean("isActive"), optional=True),
}
APPLY_FIELDS = {"packageId": Field(*uuid_value("packageId"))}
REMOVE_FIELDS = {"reason": Field(*string("reason", 500, 5))}
LIST_FIELDS = {"all": Field(*boolean("all"), optional=True)}
