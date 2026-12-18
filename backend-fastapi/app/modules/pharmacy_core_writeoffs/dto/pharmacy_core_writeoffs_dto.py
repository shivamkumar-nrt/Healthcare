"""Request and query validation schemas for write-offs and stock adjustments."""

from app.core.pharmacy_http import (
    choice,
    date_field,
    flag,
    text_field,
    uuid_field,
    whole,
)
from app.modules.pharmacy_core_writeoffs.entity.pharmacy_core_writeoffs_entity import (
    STATUSES,
    VARIANCE_REASONS,
    WRITE_OFF_REASONS,
)

ADJUSTMENT = {
    "medicineId": uuid_field("medicineId"), "batchId": uuid_field("batchId"),
    "direction": choice("direction", ("increase", "decrease")),
    "quantity": whole("quantity", 1, optional=False),
    "reasonCode": choice("reasonCode", VARIANCE_REASONS), "notes": text_field("notes", 500),
    "warehouseId": uuid_field("warehouseId", True), "pharmacyId": uuid_field("pharmacyId", True),
    "approveNow": flag("approveNow")}
DECIDE = {"approve": flag("approve", optional=False), "reason": text_field("reason", 500)}
WRITE_OFF = {
    "batchId": uuid_field("batchId"), "quantity": whole("quantity", 1, optional=False),
    "reason": choice("reason", WRITE_OFF_REASONS), "notes": text_field("notes", 2000),
    "warehouseId": uuid_field("warehouseId", True), "pharmacyId": uuid_field("pharmacyId", True)}
ADJUSTMENT_QUERY = {"status": choice("status", STATUSES, True),
                    "branchId": uuid_field("branchId", True)}
WRITE_OFF_QUERY = {**ADJUSTMENT_QUERY, "dateFrom": date_field("dateFrom", True),
                   "dateTo": date_field("dateTo", True)}
