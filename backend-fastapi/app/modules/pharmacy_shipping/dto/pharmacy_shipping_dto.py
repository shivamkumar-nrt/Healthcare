"""Request validation schemas for pharmacy shipping."""

import re

from app.core.dto import Field
from app.core.pharmacy_http import choice, date_field, flag, money, text_field, uuid_field, whole
from app.modules.pharmacy_shipping.entity.pharmacy_shipping_entity import MOVES, STATUSES

COURIER_QUERY = {"includeInactive": flag("includeInactive"),
                 "search": text_field("search", 120)}
_CODE = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,39}")
COURIER = {
    "name": text_field("name", 120, False, 2),
    "code": Field((lambda v: isinstance(v, str) and bool(_CODE.fullmatch(v)),
                   "code must be letters, digits, - or _ (up to 40), starting with a letter or"
                   " digit"),
                  (lambda v: isinstance(v, str), "code must be a string")),
    "trackingUrlTemplate": text_field("trackingUrlTemplate", 500, False),
    "contactPhone": text_field("contactPhone", 20), "supportsCod": flag("supportsCod"),
    "active": flag("active"), "notes": text_field("notes", 1000)}
COURIER_PATCH = {k: Field(*f.rules, optional=True) for k, f in COURIER.items()}
SHIPMENT_QUERY = {
    "shipmentStatus": choice("shipmentStatus", STATUSES, True),
    "courierId": uuid_field("courierId", True), "active": flag("active"),
    "overdue": flag("overdue"), "search": text_field("search", 120),
    "from": date_field("from", True), "to": date_field("to", True),
    "branchId": uuid_field("branchId", True)}
SHIP = {"courierId": uuid_field("courierId"), "awbNumber": text_field("awbNumber", 60, False),
        "expectedBy": date_field("expectedBy", True),
        "packageWeightGrams": whole("packageWeightGrams", 1, 100000),
        "packageCount": whole("packageCount", 1, 100),
        "shippingCharge": money("shippingCharge", True, 0, 1000000)}
MOVE = {"status": choice("status", MOVES), "note": text_field("note", 500),
        "codCollected": flag("codCollected")}
