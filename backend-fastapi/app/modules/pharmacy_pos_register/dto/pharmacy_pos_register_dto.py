"""Request validation schemas for the POS sales register."""

from app.core import pharmacy_pos_dto as shapes
from app.core.pharmacy_http import (
         choice,
         date_field,
         flag,
         text_field,
         uuid_field,
         whole,
)

_SCOPE = {"branchId": uuid_field("branchId", True), "pharmacyId": uuid_field("pharmacyId", True)}
_PERIOD = {"dateFrom": date_field("dateFrom", True), "dateTo": date_field("dateTo", True)}
SALES = {**_PERIOD, "search": text_field("search", 120),
         "customerType": shapes.enum("customerType", shapes.CUSTOMER_TYPES, True),
         "paymentMethod": shapes.enum("paymentMethod", shapes.METHODS, True),
         "kind": shapes.enum("kind", shapes.KINDS, True),
         "linkedPrescription": flag("linkedPrescription"),
         "paymentStatus": choice("paymentStatus", shapes.STATUSES, True),
         "dueOnly": flag("dueOnly"), "patientId": uuid_field("patientId", True),
         "limit": whole("limit", 1, 500), **_SCOPE}
DASHBOARD = {**_PERIOD, **_SCOPE}
