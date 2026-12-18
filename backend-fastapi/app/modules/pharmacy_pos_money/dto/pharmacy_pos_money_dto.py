"""Request validation schemas for refunds, supplier bills and payments, and cash closures."""

from app.core import dto
from app.core.dto import Field
from app.core.pharmacy_http import (choice, date_field, flag, list_of, money, text_field,
                                    uuid_field)
from app.modules.pharmacy_pos_money.entity.pharmacy_pos_money_entity import BILL_PARTS


REFUND = {"amount": money("amount", False, 0.01),
          "refundMethod": text_field("refundMethod", 40), "notes": text_field("notes", 500)}

PARTS = ("discountAmount", *BILL_PARTS)


def _amount(key: str, low: float = 0, optional: bool = True) -> Field:
    return Field(*dto.number(key, low, None, None), optional=optional)


BILL = {"supplierId": uuid_field("supplierId"),
        "supplierBillNo": text_field("supplierBillNo", 120, optional=False),
        "billDate": date_field("billDate"), "dueDate": date_field("dueDate", True),
        "purchaseOrderId": uuid_field("purchaseOrderId", True),
        "subtotal": _amount("subtotal", optional=False),
        **{k: _amount(k) for k in PARTS},
        "roundOffAmount": Field((dto.is_number, "roundOffAmount must be a number conforming to the"
                                 " specified constraints"), optional=True),
        "notes": text_field("notes", 2000)}

_METHODS = ("Cash", "Cheque", "NEFT", "RTGS", "UPI", "Adjustment")
ALLOCATION = {"billId": uuid_field("billId"),
              "amount": _amount("amount", 0.01, False)}
CREDIT = {"purchaseReturnId": uuid_field("purchaseReturnId"),
          "amount": money("amount", False, 0.01)}
PAYMENT = {"supplierId": uuid_field("supplierId"), "paymentDate": date_field("paymentDate"),
           "method": choice("method", _METHODS), "referenceNo": text_field("referenceNo", 120),
           "amount": _amount("amount", optional=False),
           "allocations": list_of("allocations", ALLOCATION, optional=True),
           "notes": text_field("notes", 2000),
           "debitNotes": list_of("debitNotes", CREDIT, maximum=50, optional=True)}

PREVIEW = {"date": date_field("date", True), "branchId": uuid_field("branchId", True),
           "pharmacyId": uuid_field("pharmacyId", True), "cashBanked": money("cashBanked"),
           "openingFloat": money("openingFloat")}
CLOSE = {"date": date_field("date", True), "branchId": uuid_field("branchId", True),
         "pharmacyId": uuid_field("pharmacyId", True), "countedCash": money("countedCash"),
         "denominations": Field((lambda v: isinstance(v, dict), "denominations must be an object"),
                                optional=True),
         "cashBanked": money("cashBanked"),
         "varianceReason": text_field("varianceReason", 1000),
         "openingFloat": money("openingFloat"), "notes": text_field("notes", 1000)}
REOPEN = {"reason": text_field("reason", 1000, optional=False)}
CLOSURES = {"dateFrom": date_field("dateFrom", True), "dateTo": date_field("dateTo", True),
            "branchId": uuid_field("branchId", True),
            "includeReopened": flag("includeReopened")}
