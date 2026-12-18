"""Request validation schemas for pre- and discharge authorisations."""

from app.core.insurance import in_field, number_field, text_field, uuid_field

DECIDE = {
    "status": in_field("status", ("UNDER_REVIEW", "QUERY", "APPROVED", "PARTIALLY_APPROVED",
                                  "REJECTED")),
    "approvedAmount": number_field("approvedAmount", 0, decimals=None, optional=True),
    "externalReference": text_field("externalReference", 100, optional=True),
    "remarks": text_field("remarks", 2000, optional=True),
}
RESPOND = {"response": text_field("response", 2000, 1)}

PRE_AUTH = {
    "branchId": uuid_field("branchId"),
    "patientInsuranceLinkId": uuid_field("patientInsuranceLinkId"),
    "diagnosis": text_field("diagnosis", 2000, 1),
    "procedure": text_field("procedure", 500, 1),
    "requestedAmount": number_field("requestedAmount", 0, decimals=None),
    "hbpPackageId": uuid_field("hbpPackageId", True),
    "packageCode": text_field("packageCode", 60, optional=True),
    "packageName": text_field("packageName", 200, optional=True),
    "admissionId": uuid_field("admissionId", True),
}
ENHANCE = {
    "additionalAmount": number_field("additionalAmount", 1, decimals=None),
    "reason": text_field("reason", 2000, 1),
    "clinicalNotes": text_field("clinicalNotes", 2000, optional=True),
}
CANCEL = {"reason": text_field("reason", 2000, optional=True)}

DISCHARGE = {
    "branchId": uuid_field("branchId"),
    "patientInsuranceLinkId": uuid_field("patientInsuranceLinkId"),
    "preAuthorizationId": uuid_field("preAuthorizationId"),
    "billReference": text_field("billReference", 100, optional=True),
    "surgeryDetails": text_field("surgeryDetails", 4000, optional=True),
    "dischargeSummary": text_field("dischargeSummary", 4000, optional=True),
    "requestedAmount": number_field("requestedAmount", 0, decimals=None),
    "admissionId": uuid_field("admissionId", True),
}
