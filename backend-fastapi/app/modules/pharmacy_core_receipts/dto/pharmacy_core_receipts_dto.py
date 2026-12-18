"""Query validation schemas for goods receipts."""

from app.core.pharmacy_http import date_field, text_field, uuid_field, whole

LIST = {"search": text_field("search", 120), "supplierId": uuid_field("supplierId", True),
        "dateFrom": date_field("dateFrom", True), "dateTo": date_field("dateTo", True),
        "limit": whole("limit", 1, 1000)}
NEXT = {"pharmacyId": uuid_field("pharmacyId", True),
        "warehouseId": uuid_field("warehouseId", True),
        "receiptDate": date_field("receiptDate", True)}
