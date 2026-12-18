"""Request validation schemas for department stores, indents and consumptions."""

from app.core.pharmacy_http import choice, date_field, flag, list_of, text_field, uuid_field, whole
from app.modules.pharmacy_core_stores.entity.pharmacy_core_stores_entity import (
    CONSUMPTION_REASONS,
    FEFO_REASONS,
    INDENT_STATUSES,
)

STORE = {"name": text_field("name", 255, optional=False),
         "code": text_field("code", 40, optional=False), "branchId": uuid_field("branchId"),
         "departmentId": uuid_field("departmentId", True), "wardId": uuid_field("wardId", True),
         "custodianUserId": uuid_field("custodianUserId", True),
         "description": text_field("description", 1000)}
STORE_UPDATE = {"name": text_field("name", 255), "departmentId": uuid_field("departmentId", True),
                "wardId": uuid_field("wardId", True),
                "custodianUserId": uuid_field("custodianUserId", True),
                "description": text_field("description", 1000), "isActive": flag("isActive")}
QTY = whole("qty", 1, optional=False)
INDENT_LINE = {"medicineId": uuid_field("medicineId"), "qty": QTY,
               "notes": text_field("notes", 500)}
INDENT = {"departmentStoreId": uuid_field("departmentStoreId"),
          "sourcePharmacyId": uuid_field("sourcePharmacyId", True),
          "purpose": text_field("purpose", 500), "requiredBy": date_field("requiredBy", True),
          "submit": flag("submit"), "items": list_of("items", INDENT_LINE, minimum=1),
          "notes": text_field("notes", 2000)}
INDENT_UPDATE = {"purpose": text_field("purpose", 500),
                 "requiredBy": date_field("requiredBy", True),
                 "items": list_of("items", INDENT_LINE, optional=True), "submit": flag("submit"),
                 "notes": text_field("notes", 2000)}
ISSUE_BODY = {
    "sourcePharmacyId": uuid_field("sourcePharmacyId", True),
    "items": list_of("items", {
        "indentItemId": uuid_field("indentItemId"), "qty": QTY,
        "batchId": uuid_field("batchId", True),
        "fefoOverrideReason": choice("fefoOverrideReason", FEFO_REASONS, True),
        "fefoOverrideNote": text_field("fefoOverrideNote", 500)}, minimum=1),
    "notes": text_field("notes", 2000)}
RETURN_BODY = {
    "pharmacyId": uuid_field("pharmacyId", True),
    "items": list_of("items", {"indentItemId": uuid_field("indentItemId"), "qty": QTY,
                               "batchId": uuid_field("batchId")}, minimum=1),
    "reason": text_field("reason", 500), "notes": text_field("notes", 2000)}
CANCEL = {"reason": text_field("reason", 500)}
CONSUMPTION = {
    "departmentStoreId": uuid_field("departmentStoreId"),
    "procedureRecordId": uuid_field("procedureRecordId", True),
    "reason": choice("reason", CONSUMPTION_REASONS),
    "items": list_of("items", {
        "medicineId": uuid_field("medicineId"), "qty": QTY, "batchId": uuid_field("batchId", True),
        "indentItemId": uuid_field("indentItemId", True),
        "fefoOverrideReason": choice("fefoOverrideReason", FEFO_REASONS, True)}, minimum=1),
    "notes": text_field("notes", 2000)}
LIMIT = whole("limit", 1)
INDENT_QUERY = {"departmentStoreId": uuid_field("departmentStoreId", True),
                "branchId": uuid_field("branchId", True),
                "status": choice("status", INDENT_STATUSES, True), "limit": LIMIT}
CONSUMPTION_QUERY = {"departmentStoreId": uuid_field("departmentStoreId", True),
                     "procedureRecordId": uuid_field("procedureRecordId", True),
                     "reason": choice("reason", CONSUMPTION_REASONS, True), "limit": LIMIT}
