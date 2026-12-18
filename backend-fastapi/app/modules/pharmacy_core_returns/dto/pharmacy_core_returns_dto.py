"""Request validation schemas for purchase returns."""

from app.core.pharmacy_http import (
        choice,
        date_field,
        list_of,
        money,
        text_field,
        uuid_field,
        whole,
)
from app.modules.pharmacy_core_returns.entity.pharmacy_core_returns_entity import REASONS, STATUSES

LINE = {"batchId": uuid_field("batchId"), "qty": whole("qty", 1, optional=False),
        "unitPrice": money("unitPrice", decimals=None)}
CREATE = {
    "supplierId": uuid_field("supplierId"), "reason": choice("reason", REASONS),
    "purchaseOrderId": uuid_field("purchaseOrderId", True),
    "supplierInvoiceNo": text_field("supplierInvoiceNo", 120),
    "items": list_of("items", LINE, 1), "notes": text_field("notes", 2000)}
CANCEL = {"reason": text_field("reason", 500)}
SETTLE = {"amount": money("amount", False, decimals=None)}
QUERY = {"supplierId": uuid_field("supplierId", True),
         "status": choice("status", STATUSES, True),
         "dateFrom": date_field("dateFrom", True), "dateTo": date_field("dateTo", True)}
