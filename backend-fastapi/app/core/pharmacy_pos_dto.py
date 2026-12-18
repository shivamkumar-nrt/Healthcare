"""dto/pos.dto.ts: the request shapes of the counter routes."""

from app.core import dto
from app.core.dto import Field
from app.core.pharmacy_http import (choice, date_field, list_of, money, text_field, uuid_field,
                                    whole)

CUSTOMER_TYPES = ("walkin", "patient")
METHODS = ("Cash", "Card", "UPI", "Online")
KINDS = ("Sale", "Adjustment")
STATUSES = ("Paid", "Partial", "Pending")
FEFO_REASONS = ("Patient course length", "Physical stock location", "Damaged pack",
                "Batch recall hold", "Customer request", "Reserved for patient")


def enum(key: str, values: tuple, optional: bool = False) -> Field:
    return Field(*dto.enum_of(key, values), optional=optional)


def _uuid(key: str) -> Field:
    return uuid_field(key, True)


def _amount(key: str, low: float = 0, high=None, decimals=None) -> Field:
    return money(key, True, low, high, decimals)


SPLIT = {"method": choice("method", METHODS), "amount": money("amount", False, 0.01, None, None),
         "referenceNo": text_field("referenceNo", 120)}

LINE = {"medicineId": uuid_field("medicineId"), "qty": whole("qty", 1, optional=False),
        "batchId": _uuid("batchId"),
        "fefoOverrideReason": choice("fefoOverrideReason", FEFO_REASONS, True),
        "fefoOverrideNote": text_field("fefoOverrideNote", 500),
        "discountPercent": _amount("discountPercent", 0, 100),
        "packageEntitlementId": _uuid("packageEntitlementId"),
        "substitutedForMedicineId": _uuid("substitutedForMedicineId")}

QUOTE_LINE = {k: LINE[k] for k in ("medicineId", "qty", "discountPercent", "batchId")}

QUOTE = {"items": list_of("items", QUOTE_LINE, 1, 200),
         "discountPercent": _amount("discountPercent", 0, 100, 2),
         "deliveryCharge": _amount("deliveryCharge"),
         "buyerGstin": text_field("buyerGstin", 20), "branchId": _uuid("branchId")}

HELD = {
    "payments": list_of("payments", SPLIT, optional=True),
    "deliveryCharge": _amount("deliveryCharge"),
    "discountApprovedByUserId": _uuid("discountApprovedByUserId"),
    "discountApprovalNote": text_field("discountApprovalNote", 500),
    "discountApprovalPin": text_field("discountApprovalPin", 12),
    "buyerGstin": text_field("buyerGstin", 20), "branchId": _uuid("branchId"),
    "pharmacyId": _uuid("pharmacyId"),
    "customerType": enum("customerType", CUSTOMER_TYPES), "patientId": _uuid("patientId"),
    "customerName": text_field("customerName", 255),
    "customerMobile": text_field("customerMobile", 20),
    "paymentMethod": enum("paymentMethod", METHODS),
    "discountPercent": _amount("discountPercent", 0, 100, 2),
    "paidAmount": _amount("paidAmount", 0, None, 2),
    "consultationId": _uuid("consultationId"), "prescriptionId": _uuid("prescriptionId"),
    "doctorId": _uuid("doctorId"), "doctorName": text_field("doctorName", 160),
    "doctorRegistrationNo": text_field("doctorRegistrationNo", 60),
    "outsideDoctorId": _uuid("outsideDoctorId"),
    "items": list_of("items", LINE, 1), "notes": text_field("notes", 500),
}

CHECKOUT = {"clientRequestId": text_field("clientRequestId", 64),
            "takenOfflineAt": date_field("takenOfflineAt", True),
            "walletAmount": _amount("walletAmount", 0, None, 2), **HELD}

COLLECT = {"payments": list_of("payments", SPLIT, 1, 5), "notes": text_field("notes", 500)}

SALE_NUMBERS = "deliveryCharge discountPercent paidAmount walletAmount expectedEditCount"
SALE_NESTED = {"payments": {"number": "amount"},
               "items": {"number": "qty discountPercent"}}
