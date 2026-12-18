"""Claims desk request validation schemas."""

from app.core.insurance import date_field, in_field, number_field, text_field, uuid_field


DECIDE = {
    "status": in_field("status", ("APPROVED", "PARTIALLY_APPROVED", "REJECTED")),
    "approvedAmount": number_field("approvedAmount", 0, decimals=None, optional=True),
    "remarks": text_field("remarks", 2000, optional=True),
}
SETTLE = {
    "settledAmount": number_field("settledAmount", 0, decimals=None),
    "settlementReference": text_field("settlementReference", 100, 1),
    "remarks": text_field("remarks", 2000, optional=True),
}
CASHLESS = {
    "branchId": uuid_field("branchId"),
    "patientInsuranceLinkId": uuid_field("patientInsuranceLinkId"),
    "preAuthorizationId": uuid_field("preAuthorizationId", True),
    "dischargeAuthorizationId": uuid_field("dischargeAuthorizationId", True),
    "diagnosis": text_field("diagnosis", 2000, 1),
    "requestedAmount": number_field("requestedAmount", 0, decimals=None),
    "hbpPackageId": uuid_field("hbpPackageId", True),
    "packageCode": text_field("packageCode", 60, optional=True),
    "packageName": text_field("packageName", 200, optional=True),
    "admissionId": uuid_field("admissionId", True),
}
REIMBURSEMENT = {
    "branchId": uuid_field("branchId"),
    "patientInsuranceLinkId": uuid_field("patientInsuranceLinkId"),
    "diagnosis": text_field("diagnosis", 2000, 1),
    "treatmentDate": date_field("treatmentDate"),
    "billReference": text_field("billReference", 100, 1),
    "billAmount": number_field("billAmount", 0, decimals=None),
    "claimedAmount": number_field("claimedAmount", 0, decimals=None),
    "admissionId": uuid_field("admissionId", True),
}
