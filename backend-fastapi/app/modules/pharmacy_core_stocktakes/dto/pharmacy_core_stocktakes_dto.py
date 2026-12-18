"""Request validation schemas for pharmacy stock takes."""

from app.core.pharmacy_http import choice, flag, list_of, text_field, uuid_field, whole
from app.modules.pharmacy_core_stocktakes.entity.pharmacy_core_stocktakes_entity import STATUSES, VARIANCE_REASONS

START = {"warehouseId": uuid_field("warehouseId", True),
         "pharmacyId": uuid_field("pharmacyId", True),
         "departmentStoreId": uuid_field("departmentStoreId", True),
         "rackFilter": text_field("rackFilter", 80), "notes": text_field("notes", 2000)}
COUNTS = {"lines": list_of("lines", {
    "lineId": uuid_field("lineId"), "countedQty": whole("countedQty", 0, optional=False),
    "reasonCode": choice("reasonCode", VARIANCE_REASONS, True),
    "notes": text_field("notes", 500)}, minimum=1), "submit": flag("submit")}
CANCEL = {"reason": text_field("reason", 500)}
QUERY = {"status": choice("status", STATUSES, True),
         "branchId": uuid_field("branchId", True)}
