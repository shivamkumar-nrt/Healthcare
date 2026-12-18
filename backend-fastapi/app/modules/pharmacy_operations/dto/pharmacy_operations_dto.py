"""Request validation schemas for replacements, deliveries and rate rules."""

from app.core import dto
from app.core.dto import Field
from app.core.nest_rules import is_uuid4122
from app.core.pharmacy_http import choice, date_field, flag, money, text_field, uuid_field, whole
from app.modules.pharmacy_operations.entity.pharmacy_operations_entity import DIRECTIONS, REASONS, RULE_TYPES


def enum(key: str, values: tuple, optional: bool = False) -> Field:
    return Field(*dto.enum_of(key, values), optional=optional)


REPLACEMENT_QUERY = {
    "direction": enum("direction", DIRECTIONS, True),
    "status": enum("status", ("Pending", "Completed", "Cancelled"), True),
    "search": text_field("search", 120), "from": date_field("from", True),
    "to": date_field("to", True)}
REPLACEMENT = {
    "direction": enum("direction", DIRECTIONS), "replacementDate": date_field("replacementDate"),
    "medicineId": uuid_field("medicineId"), "quantity": whole("quantity", 1, None, False),
    "reason": enum("reason", REASONS), "batchNo": text_field("batchNo", 60),
    "replacementMedicineId": uuid_field("replacementMedicineId", True),
    "replacementBatchNo": text_field("replacementBatchNo", 60),
    "patientId": uuid_field("patientId", True), "supplierId": uuid_field("supplierId", True),
    "counterpartyName": text_field("counterpartyName", 180),
    "againstReference": text_field("againstReference", 60), "notes": text_field("notes", 1000)}
COMPLETE = {"replacementBatchNo": text_field("replacementBatchNo", 60),
            "notes": text_field("notes", 1000)}
CANCEL = {"reason": text_field("reason", 500, False)}
DELIVERY_QUERY = {
    "status": enum("status", ("Pending", "Dispatched", "Delivered", "Failed", "Cancelled"), True),
    "search": text_field("search", 120), "from": date_field("from", True),
    "to": date_field("to", True), "branchId": uuid_field("branchId", True)}
DELIVERY = {
    "saleId": uuid_field("saleId"), "recipientName": text_field("recipientName", 180, False),
    "address": text_field("address", 1000, False),
    "recipientPhone": text_field("recipientPhone", 20), "pincode": text_field("pincode", 12),
    "scheduledFor": date_field("scheduledFor", True),
    "scheduledSlot": text_field("scheduledSlot", 120),
    "assignedTo": text_field("assignedTo", 120), "courier": text_field("courier", 120),
    "deliveryCharge": money("deliveryCharge"), "codAmount": money("codAmount"),
    "notes": text_field("notes", 1000)}
MOVE = {
    "status": choice("status", ("Dispatched", "Delivered", "Failed", "Cancelled")),
    "assignedTo": text_field("assignedTo", 120), "courier": text_field("courier", 120),
    "trackingRef": text_field("trackingRef", 80),
    "failureReason": text_field("failureReason", 500), "codCollected": flag("codCollected")}
RULE_QUERY = {"ruleType": enum("ruleType", RULE_TYPES, True),
              "activeOn": date_field("activeOn", True), "search": text_field("search", 120),
              "includeInactive": flag("includeInactive")}
RULE = {
    "ruleType": enum("ruleType", RULE_TYPES), "name": text_field("name", 180, False),
    "medicineId": uuid_field("medicineId", True),
    "manufacturer": text_field("manufacturer", 180), "category": text_field("category", 120),
    "supplierId": uuid_field("supplierId", True), "patientId": uuid_field("patientId", True),
    "buyQty": whole("buyQty", 1), "freeQty": whole("freeQty", 1),
    "rateBasis": enum("rateBasis", ("Percent", "FixedRate"), True),
    "discountPercent": money("discountPercent"), "fixedRate": money("fixedRate"),
    "validFrom": date_field("validFrom"), "validTo": date_field("validTo"),
    "isActive": flag("isActive"), "notes": text_field("notes", 1000)}
RULE_CASTS = {"number": "buyQty freeQty discountPercent fixedRate", "boolean": "isActive"}
PREVIEW_QUERY = {"medicineId": uuid_field("medicineId"),
                 "quantity": whole("quantity", 1, None, False), "on": date_field("on", True),
                 "supplierId": uuid_field("supplierId", True),
                 "patientId": uuid_field("patientId", True)}


def _items(value):
    return value if isinstance(value, list) else [value]


TERMS_QUERY = {
    "supplierId": uuid_field("supplierId"),
    "medicineIds": Field(
        (lambda v: all(is_uuid4122(x) for x in _items(v)),
         "each value in medicineIds must be a UUID"),
        (lambda v: isinstance(v, list) and len(v) <= 200,
         "medicineIds must contain no more than 200 elements"),
        (lambda v: isinstance(v, list) and len(v) >= 1,
         "medicineIds must contain at least 1 elements"),
        (lambda v: isinstance(v, list), "medicineIds must be an array")),
    "on": date_field("on", True)}
