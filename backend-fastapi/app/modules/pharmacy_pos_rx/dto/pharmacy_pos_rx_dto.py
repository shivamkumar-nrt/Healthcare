"""Request validation schemas for the prescription queue and dispensing."""

from app.core.pharmacy_http import choice, list_of, text_field, uuid_field, whole

QUERY = {"branchId": uuid_field("branchId", True), "pharmacyId": uuid_field("pharmacyId", True),
         "date": text_field("date", 10**9), "search": text_field("search", 120),
         "status": choice("status", ("Pending", "Partially Dispensed", "Dispensed"), True),
         "page": whole("page", 1), "limit": whole("limit", 1, 100),
         "sortBy": text_field("sortBy", 10**9)}
FEFO_REASONS = ("Patient course length", "Physical stock location", "Damaged pack",
                "Batch recall hold", "Customer request", "Reserved for collection", "Other")
ITEM = {"medicineId": uuid_field("medicineId"), "qty": whole("qty", 1, optional=False),
        "batchId": uuid_field("batchId", True),
        "fefoOverrideReason": choice("fefoOverrideReason", FEFO_REASONS, True),
        "fefoOverrideNote": text_field("fefoOverrideNote", 500),
        "notes": text_field("notes", 500), "referenceCode": text_field("referenceCode", 120)}
DISPENSE = {"pharmacyId": uuid_field("pharmacyId", True),
            "items": list_of("items", ITEM, 1)}
