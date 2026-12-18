"""Request and query validation schemas for vials."""

from app.core.pharmacy_http import (
    choice,
    flag,
    money,
    text_field,
    uuid_field,
)
from app.modules.pharmacy_core_vials.entity.pharmacy_core_vials_entity import CLOSE_REASONS

QUERY = {"medicineId": uuid_field("medicineId", True), "batchId": uuid_field("batchId", True),
         "includeClosed": flag("includeClosed")}
OPEN = {"medicineId": uuid_field("medicineId"), "batchId": uuid_field("batchId"),
        "pharmacyId": uuid_field("pharmacyId", True),
        "warehouseId": uuid_field("warehouseId", True), "notes": text_field("notes", 500)}
DRAW = {"medicineId": uuid_field("medicineId"),
        "units": money("units", optional=False, low=0.001, decimals=None),
        "pharmacyId": uuid_field("pharmacyId", True),
        "warehouseId": uuid_field("warehouseId", True)}
DISCARD = {"reason": choice("reason", CLOSE_REASONS), "notes": text_field("notes", 500)}
