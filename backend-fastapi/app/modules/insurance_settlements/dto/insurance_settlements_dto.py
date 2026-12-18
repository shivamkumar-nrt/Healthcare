"""Request validation schemas for insurance settlements and reconciliations."""

from app.core.insurance import date_field, in_field, number_field, text_field, uuid_field

SETTLEMENT = {
    "branchId": uuid_field("branchId"),
    "claimType": in_field("claimType", ("CASHLESS_CLAIM", "REIMBURSEMENT_CLAIM")),
    "claimId": uuid_field("claimId"),
    "claimedAmount": number_field("claimedAmount", 0, decimals=None),
}
PROCESS = {
    "approvedAmount": number_field("approvedAmount", 0, decimals=None, optional=True),
    "deductions": number_field("deductions", 0, decimals=None, optional=True),
    "remarks": text_field("remarks", 2000, optional=True),
}
SETTLE = {
    "settledAmount": number_field("settledAmount", 0, decimals=None),
    "paymentReference": text_field("paymentReference", 100, 1),
    "paymentMode": in_field("paymentMode", ("NEFT", "RTGS", "UPI", "CHEQUE", "OTHER")),
    "settlementDate": date_field("settlementDate"),
    "remarks": text_field("remarks", 2000, optional=True),
}
REMARKS = {"remarks": text_field("remarks", 2000, 1)}
RECONCILIATION = {"branchId": uuid_field("branchId"), "settlementId": uuid_field("settlementId")}
RECONCILE = {
    "receivedAmount": number_field("receivedAmount", 0, decimals=None),
    "bankReference": text_field("bankReference", 100, 1),
    "reconciliationDate": date_field("reconciliationDate"),
    "remarks": text_field("remarks", 2000, optional=True),
}
