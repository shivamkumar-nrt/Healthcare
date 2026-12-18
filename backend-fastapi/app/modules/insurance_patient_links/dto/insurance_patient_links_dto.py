"""Request validation schemas for patient insurance links."""

from app.core import dto
from app.core.insurance import bool_field, date_field, in_field, text_field, uuid_field

BENEFICIARY = {
    "pmjayId": text_field("pmjayId", 60, 1),
    "familyId": text_field("familyId", 40, 1),
    "beneficiaryName": text_field("beneficiaryName", 150, 1),
    "gender": in_field("gender", ("M", "F", "O")),
    "age": dto.Field(*dto.integer("age", 0, 130)),
    "cardStatus": in_field("cardStatus", ("ISSUED", "PENDING_EKYC")),
    "state": text_field("state", 100),
    "district": text_field("district", 100),
    "category": in_field("category", ("RURAL", "URBAN")),
    "validTill": date_field("validTill"),
}


def _nested(name: str, optional: bool) -> dto.Field:
    return dto.Field(
        (lambda v: isinstance(v, (dict, list)),
         f"nested property {name} must be either object or array"),
        optional=optional, items=BENEFICIARY)


LINK = {
    "branchId": uuid_field("branchId"),
    "patientId": uuid_field("patientId"),
    "appointmentId": uuid_field("appointmentId", True),
    "policyId": uuid_field("policyId"),
    "tpaId": uuid_field("tpaId", True),
    "claimTypeId": uuid_field("claimTypeId"),
    "memberId": text_field("memberId", 60, 1),
    "cardReference": text_field("cardReference", 100, optional=True),
    "verificationStatus": in_field("verificationStatus", ("PENDING", "VERIFIED", "REJECTED"), True),
    "pmjayBeneficiary": _nested("pmjayBeneficiary", True),
    "matchOverrideReason": text_field("matchOverrideReason", 500, optional=True),
    "isActive": bool_field("isActive"),
    "admissionId": uuid_field("admissionId", True),
}
SEARCH = {
    "searchType": in_field("searchType", ("FAMILY_ID", "AADHAAR", "PMJAY_ID")),
    "searchValue": text_field("searchValue", 60, 1),
    "state": text_field("state", 100, optional=True),
    "branchId": uuid_field("branchId", True),
}
CONSENT = {"mode": in_field("mode", ("WRITTEN", "VERBAL", "OTP")),
           "accepted": bool_field("accepted", False)}
OTP = {"otp": text_field("otp", 6, 6)}


def match_fields(absent: bool) -> dict:
    """@ValidateNested alone: an absent beneficiary is not checked, a null one is."""
    return {"patientId": uuid_field("patientId"),
            "beneficiary": _nested("beneficiary", absent)}
