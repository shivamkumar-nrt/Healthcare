"""Insurance claim register request validation schemas."""

import re

from app.core import dto, nest_rules
from app.core.insurance import (
    bool_field, date_field, in_field, number_field, text_field, uuid_field)
from app.modules.insurance_claims.entity.insurance_claims_entity import TRANSITIONS

MAX_AMOUNT = 999999999.99
_POLICY = re.compile(r"[A-Za-z0-9][A-Za-z0-9 ./-]*")
# @Transform(blankToUndefined): blank strings count as absent, others are trimmed.
BLANKABLE = ("invoiceId", "doctorId", "insurerName", "tpaName", "policyNumber",
             "admissionReference", "diagnosisCode", "diagnosis", "expectedSettlementDate",
             "settlementReference")


def _policy_number() -> dto.Field:
    matches = (lambda v: isinstance(v, str) and bool(_POLICY.fullmatch(v)),
               "Policy number can contain only letters, digits, spaces and - / .")
    return dto.Field(matches, *dto.string("policyNumber", 120), optional=True)


FIELDS = {
    "invoiceId": uuid_field("invoiceId", True),
    "doctorId": uuid_field("doctorId", True),
    "insurerName": text_field("insurerName", 160, optional=True),
    "tpaName": text_field("tpaName", 160, optional=True),
    "policyNumber": _policy_number(),
    "claimType": in_field("claimType", ("cashless", "reimbursement")),
    "admissionReference": text_field("admissionReference", 64, optional=True),
    "diagnosisCode": text_field("diagnosisCode", 32, optional=True),
    "diagnosis": text_field("diagnosis", 500, optional=True),
    "claimedAmount": number_field("claimedAmount", 1, MAX_AMOUNT, 2),
    "remarks": text_field("remarks", 4000, optional=True),
    "expectedSettlementDate": date_field("expectedSettlementDate", True),
}
CREATE = {"patientId": uuid_field("patientId"), "submit": bool_field("submit"), **FIELDS}
STATUS = {
    "status": in_field("status", tuple(TRANSITIONS)),
    "approvedAmount": number_field("approvedAmount", 0, MAX_AMOUNT, 2, True),
    "settledAmount": number_field("settledAmount", 0, MAX_AMOUNT, 2, True),
    "settlementReference": text_field("settlementReference", 120, optional=True),
    "expectedSettlementDate": date_field("expectedSettlementDate", True),
    "remarks": text_field("remarks", 4000, optional=True),
}
LOOKUP = {
    "search": text_field("search", 100, optional=True),
    "limit": dto.Field(*dto.integer("limit", 1, 50), optional=True),
}
INVOICES = {"patientId": dto.Field(
    (lambda v: v not in (None, ""), "patientId should not be empty"),
    *nest_rules.uuid_value("patientId"))}


def transform(body) -> dict:
    body = dict(body) if isinstance(body, dict) else {}
    for name in (*BLANKABLE, "remarks"):
        if isinstance(body.get(name), str):
            body[name] = body[name].strip()
            if not body[name] and name != "remarks":
                del body[name]
    return body
