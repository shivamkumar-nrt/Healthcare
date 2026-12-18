"""Request validation schemas for internal supply."""

from app.core import dto
from app.core.dto import Field
from app.core.pharmacy_http import (
    choice, date_field, flag, list_of, text_field, uuid_field, whole,
)
from app.modules.pharmacy_stock_supply.entity.pharmacy_stock_supply_entity import DISPATCH_STATUSES, KINDS, REQUISITION_STATUSES

LINE = {"medicineId": uuid_field("medicineId"),
        "requestedQty": whole("requestedQty", 1, optional=False),
        "notes": text_field("notes", 500)}
_items = list_of("items", LINE, minimum=1, maximum=200)
# DTO-level message of @ArrayMinSize.
_items.rules = tuple(
    (test, "Add at least one item to the requisition." if "at least" in message else message)
    for test, message in _items.rules)
UPDATE = {"requiredBy": date_field("requiredBy", True), "notes": text_field("notes", 3000),
          "items": _items}
CREATE = {"pharmacyId": uuid_field("pharmacyId"),
          "sourceWarehouseId": uuid_field("sourceWarehouseId", True), "submit": flag("submit"),
          **UPDATE}
APPROVE = {"items": list_of("items", {"itemId": uuid_field("itemId"),
                                      "approvedQty": whole("approvedQty", 0, optional=False)},
                            maximum=200, optional=True)}
CANCEL = {"reason": text_field("reason", 500, False)}
SUGGEST = {"pharmacyId": uuid_field("pharmacyId")}
REQUISITION_QUERY = {
    "branchId": uuid_field("branchId", True),
    "status": choice("status", REQUISITION_STATUSES, True),
    "pharmacyId": uuid_field("pharmacyId", True),
    "sourceWarehouseId": uuid_field("sourceWarehouseId", True),
    "sourcePharmacyId": uuid_field("sourcePharmacyId", True)}
DISPATCH = {
    "requisitionId": uuid_field("requisitionId", True),
    "kind": choice("kind", ("supply", "return"), True),
    "sourceWarehouseId": uuid_field("sourceWarehouseId", True),
    "sourcePharmacyId": uuid_field("sourcePharmacyId", True),
    "destinationPharmacyId": uuid_field("destinationPharmacyId", True),
    "items": list_of("items", {"medicineId": uuid_field("medicineId"),
                               "quantity": whole("quantity", 1, optional=False),
                               "batchId": uuid_field("batchId", True),
                               "requisitionItemId": uuid_field("requisitionItemId", True)},
                     maximum=200, optional=True),
    "notes": text_field("notes", 3000)}
RECEIVE = {"items": list_of("items", {"itemId": uuid_field("itemId"),
                                      "receivedQty": whole("receivedQty", 0, optional=False),
                                      "discrepancyNote": text_field("discrepancyNote", 500)},
                            maximum=800, optional=True)}
DISPATCH_QUERY = {
    "branchId": uuid_field("branchId", True), "status": choice("status", DISPATCH_STATUSES, True),
    "warehouseId": uuid_field("warehouseId", True), "pharmacyId": uuid_field("pharmacyId", True),
    "requisitionId": uuid_field("requisitionId", True)}
_uuids = dto.uuid_list("userIds", 200)
_unique = (lambda v: isinstance(v, list) and len(v) == len({str(x) for x in v}),
           "All userIds's elements must be unique")
STAFF = {"userIds": Field(_uuids[0], _unique, *_uuids[1:])}
DASHBOARD = {"warehouseId": uuid_field("warehouseId", True),
             "pharmacyId": uuid_field("pharmacyId", True)}
HISTORY = {"page": whole("page", 1), "limit": whole("limit", 1, 200),
           "kind": choice("kind", KINDS, True), "order": choice("order", ("asc", "desc"), True),
           "dateFrom": date_field("dateFrom", True), "dateTo": date_field("dateTo", True)}
