"""Request validation schemas for pharmacy patient recall/entitlements."""

from app.core.pharmacy_http import text_field, uuid_field, whole

TRACE_QUERY = {"batchNo": text_field("batchNo", 120), "batchId": uuid_field("batchId", True)}
ENTITLEMENT = {
    "patientPackageId": uuid_field("patientPackageId"), "medicineId": uuid_field("medicineId"),
    "includedQty": whole("includedQty", 1, optional=False), "notes": text_field("notes", 500)}
