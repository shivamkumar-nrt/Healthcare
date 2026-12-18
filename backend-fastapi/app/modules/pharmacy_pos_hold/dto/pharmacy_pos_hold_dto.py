"""Request validation schemas for stock reservations."""

from app.core import pharmacy_pos_dto as shapes
from app.core.pharmacy_http import money, text_field, uuid_field, whole

LINES = {"items": {"number": "qty discountPercent"}}
CREATE = {
    "branchId": uuid_field("branchId", True), "pharmacyId": uuid_field("pharmacyId", True),
    "patientId": uuid_field("patientId", True),
    "customerName": text_field("customerName", 255),
    "customerMobile": text_field("customerMobile", 20),
    "reorderRequestId": uuid_field("reorderRequestId", True),
    "holdForHours": whole("holdForHours", 1, 720),
    "items": shapes.HELD["items"], "notes": text_field("notes", 500)}
COLLECT = {
    "branchId": uuid_field("branchId", True), "pharmacyId": uuid_field("pharmacyId", True),
    "paymentMethod": shapes.enum("paymentMethod", shapes.METHODS),
    "paidAmount": money("paidAmount", True, 0, None, 2), "notes": text_field("notes", 500)}
