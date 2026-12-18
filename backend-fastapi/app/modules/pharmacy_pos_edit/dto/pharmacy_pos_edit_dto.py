"""Validation schemas for POS settings and bill adjustments."""

from app.core import dto
from app.core import pharmacy_pos_dto as shapes
from app.core.dto import Field
from app.core.pharmacy_http import (
    choice,
    flag,
    list_of,
    money,
    text_field,
    uuid_field,
    whole,
)
from app.modules.pharmacy_pos_edit.entity.pharmacy_pos_edit_entity import ALERT_NUMBERS, REFUND_METHODS


def _bounded(key: str, high=None, decimals=None) -> Field:
    return Field(*dto.number(key, 0, high, decimals), optional=True)


_TOGGLE = {"enabled": flag("enabled")}
ALERTS = {
    "customerDues": Field(*dto.object_list("customerDues", 0)[2:], optional=True, items={
        "minOutstanding": _bounded("minOutstanding", 10_000_000, 2),
        "minAgeDays": whole("minAgeDays", 0, 365), **_TOGGLE}),
    "supplierDues": Field(*dto.object_list("supplierDues", 0)[2:], optional=True, items={
        "dueWithinDays": whole("dueWithinDays", 0, 90), "includeOverdue": flag("includeOverdue"),
        **_TOGGLE}),
    "transitOverdue": Field(*dto.object_list("transitOverdue", 0)[2:], optional=True, items={
        "olderThanDays": whole("olderThanDays", 1, 90), **_TOGGLE}),
    **{key: Field(*dto.object_list(key, 0)[2:], optional=True, items=dict(_TOGGLE))
       for key in ("nearExpiry", "stockWatch", "coldChain", "ownerDigest")},
}

SETTINGS = {
    "receiptFormat": choice("receiptFormat", ("A4", "A5", "THERMAL_80"), True),
    "invoiceTemplate": choice("invoiceTemplate", ("classic", "retail", "modern"), True),
    "showHsnSummary": flag("showHsnSummary"),
    "quantityDisplay": choice("quantityDisplay", ("both", "pack", "loose"), True),
    "allowRefillHomeDelivery": flag("allowRefillHomeDelivery"),
    "grnPrefix": text_field("grnPrefix", 20),
    "grnStartNumber": whole("grnStartNumber", 1, 999999),
    "grnYearlySeries": flag("grnYearlySeries"), "grnBranchSeries": flag("grnBranchSeries"),
    "invoicePrefix": text_field("invoicePrefix", 20),
    "receiptHeaderText": text_field("receiptHeaderText", 255),
    "receiptFooterText": text_field("receiptFooterText", 2000),
    "taxLabel": text_field("taxLabel", 40),
    "defaultTaxPercent": money("defaultTaxPercent", True, 0, 100, 2),
    "defaultPaymentMethod": shapes.enum("defaultPaymentMethod", shapes.METHODS, True),
    "defaultDiscountPercent": money("defaultDiscountPercent", True, 0, 100, 2),
    "holdBillExpiryMinutes": whole("holdBillExpiryMinutes", 1, 1440),
    "requireAdjustmentReason": flag("requireAdjustmentReason"),
    "salesReturnWindowDays": whole("salesReturnWindowDays", 0, 365),
    "enableMultiplePharmacies": flag("enableMultiplePharmacies"),
    "loyaltyEnabled": flag("loyaltyEnabled"),
    "loyaltyRupeesPerPoint": money("loyaltyRupeesPerPoint", True, 1, None, 2),
    "loyaltyPointValue": money("loyaltyPointValue", True, 0, None, 2),
    "loyaltyMinRedeemPoints": whole("loyaltyMinRedeemPoints", 0),
    "defaultWarehouseId": uuid_field("defaultWarehouseId", True),
    "defaultPharmacyId": uuid_field("defaultPharmacyId", True),
    "warehouseManagementEnabled": flag("warehouseManagementEnabled"),
    "warehouseMode": choice("warehouseMode", ("godown", "hub"), True),
    "hubPharmacyId": uuid_field("hubPharmacyId", True),
    "moveGodownStockToHub": flag("moveGodownStockToHub"),
    "allowNegativeStockWarningOnly": flag("allowNegativeStockWarningOnly"),
    "allowWalkInDueBilling": flag("allowWalkInDueBilling"),
    "alertSettings": Field((lambda v: v is None or isinstance(v, (list, dict)),
                            "nested property alertSettings must be either object or array"),
                           optional=True, items=ALERTS),
}


ADJUST = {
    "payments": list_of("payments", shapes.SPLIT, 0, 5, True),
    "reason": text_field("reason", 500),
    "collectMethod": choice("collectMethod", shapes.METHODS, True),
    "collectReferenceNo": text_field("collectReferenceNo", 100),
    "refundMethod": choice("refundMethod", REFUND_METHODS, True),
    "expectedEditCount": whole("expectedEditCount", 0),
    "deliveryCharge": money("deliveryCharge", True, 0, None, None),
    "discountApprovedByUserId": uuid_field("discountApprovedByUserId", True),
    "discountApprovalPin": text_field("discountApprovalPin", 12),
    "discountApprovalNote": text_field("discountApprovalNote", 500),
    "branchId": uuid_field("branchId", True),
    "buyerGstin": text_field("buyerGstin", 20),
    "pharmacyId": uuid_field("pharmacyId", True),
    "customerType": shapes.enum("customerType", shapes.CUSTOMER_TYPES),
    "patientId": uuid_field("patientId", True),
    "customerName": text_field("customerName", 255),
    "customerMobile": text_field("customerMobile", 20),
    "paymentMethod": shapes.enum("paymentMethod", shapes.METHODS, True),
    "discountPercent": money("discountPercent", True, 0, 100, 2),
    "paidAmount": money("paidAmount", True, 0, None, 2),
    "consultationId": uuid_field("consultationId", True),
    "prescriptionId": uuid_field("prescriptionId", True),
    "doctorId": uuid_field("doctorId", True),
    "doctorName": text_field("doctorName", 160),
    "doctorRegistrationNo": text_field("doctorRegistrationNo", 60),
    "outsideDoctorId": uuid_field("outsideDoctorId", True),
    "notes": text_field("notes", 500),
    "items": list_of("items", shapes.LINE, 1),
}


def cast_alerts(body: dict) -> dict:
    from app.core.pharmacy_values import convert
    block = body.get("alertSettings")
    if isinstance(block, dict):
        body["alertSettings"] = {
            k: convert(v, number=ALERT_NUMBERS[k]) if k in ALERT_NUMBERS and isinstance(v, dict)
            else v for k, v in block.items()}
    return body
