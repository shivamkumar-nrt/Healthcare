"""Request validation schemas for stock transfers, balances and adjustments."""

from app.core.dto import Field
from app.core.pharmacy_http import (
    choice,
    date_field,
    money,
    text_field,
    uuid_field,
    whole,
)

TYPES = ("Stock In", "Stock Out", "Adjustment", "Dispensed", "Returned", "Expired Removal",
         "Write Off", "Vial Opened", "Vial Discarded")
REFERENCES = ("Purchase Order", "Prescription", "Manual", "Audit", "Return", "POS Sale",
              "POS Return", "Indent", "Procedure", "Department Return", "Write Off",
              "Credit Note", "Purchase Return", "Stock Take", "Open Vial")
REASONS = ("Patient course length", "Physical stock location", "Damaged pack",
           "Batch recall hold", "Customer request", "Reserved for collection", "Other")

IN_TRANSIT = {"destinationPharmacyId": uuid_field("destinationPharmacyId", True),
              "sourcePharmacyId": uuid_field("sourcePharmacyId", True)}
RECEIVE = {"receivedQty": whole("receivedQty", 0, optional=False),
           "discrepancyNote": text_field("discrepancyNote", 500)}
CANCEL = {"reason": text_field("reason", 500, False)}
TRANSFER = {
    "medicineId": uuid_field("medicineId"),
    "sourceWarehouseId": uuid_field("sourceWarehouseId", True),
    "sourcePharmacyId": uuid_field("sourcePharmacyId", True),
    "destinationPharmacyId": uuid_field("destinationPharmacyId"),
    "batchId": uuid_field("batchId", True),
    "fefoOverrideReason": choice("fefoOverrideReason", REASONS, True),
    "quantity": whole("quantity", 1, optional=False),
    "reason": text_field("reason", 500), "notes": Field(
        (lambda v: isinstance(v, str), "notes must be a string"), optional=True),
}
BALANCES = {"medicineId": uuid_field("medicineId", True),
            "locationType": choice("locationType", ("warehouse", "pharmacy", "department"), True),
            "warehouseId": uuid_field("warehouseId", True),
            "pharmacyId": uuid_field("pharmacyId", True)}
ADJUSTMENT = {
    "type": choice("type", TYPES),
    "quantity": Field((lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)
                       and float(v).is_integer(), "quantity must be an integer number")),
    "direction": choice("direction", ("increase", "decrease"), True),
    "batchId": uuid_field("batchId", True),
    "fefoOverrideReason": choice("fefoOverrideReason", REASONS, True),
    "batchNo": text_field("batchNo", 120), "expiryDate": date_field("expiryDate", True),
    "mfgDate": date_field("mfgDate", True), "mrp": money("mrp", decimals=None),
    "supplierId": uuid_field("supplierId", True),
    "supplierInvoiceNo": text_field("supplierInvoiceNo", 120),
    "unitPrice": money("unitPrice", decimals=None),
    "warehouseId": uuid_field("warehouseId", True), "pharmacyId": uuid_field("pharmacyId", True),
    "referenceType": choice("referenceType", REFERENCES, True),
    "referenceId": text_field("referenceId", 120),
    "referenceCode": text_field("referenceCode", 120), "reason": text_field("reason", 500),
    "notes": Field((lambda v: isinstance(v, str), "notes must be a string"), optional=True),
}
