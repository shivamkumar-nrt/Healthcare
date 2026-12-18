"""Request validation schemas for blood requests."""

from app.core import dto as rules
from app.core.blood_bank import http
from app.core.blood_bank.constants import BLOOD_GROUPS, REQUEST_STATUSES
from app.core.dto import Field
from app.core.jsnum import to_number

ENCOUNTER_TYPES = ("OPD", "IPD", "EMERGENCY")


def _text(key: str, maximum: int, minimum: int = 0, optional: bool = True) -> Field:
    return Field(*rules.string(key, maximum, minimum), optional=optional)


# In the DTO's declaration order, which is the order the faults are reported in.
EDITABLE = {
    "encounterType": http.one_of_field("encounterType", ENCOUNTER_TYPES, optional=True),
    "encounterId": _text("encounterId", 64),
    "departmentId": http.uuid_field("departmentId", optional=True),
    "bloodBankId": http.uuid_field("bloodBankId", optional=True),
    "wardName": _text("wardName", 80),
    "bedLabel": _text("bedLabel", 40),
    "doctorUserId": http.uuid_field("doctorUserId", optional=True),
    "componentCode": _text("componentCode", 60, 1, optional=False),
    "bloodGroup": http.one_of_field("bloodGroup", BLOOD_GROUPS),
    "quantity": http.int_field("quantity", 1, optional=False),
    "priority": _text("priority", 60, 1, optional=False),
    "requiredAt": Field(*http.iso_date("requiredAt")),
    "clinicalIndication": _text("clinicalIndication", 2000),
    "notes": _text("notes", 2000),
}
FIELDS = {
    "patientId": http.uuid_field("patientId"),
    **EDITABLE,
    "submit": Field(*rules.boolean("submit"), optional=True),
    "idempotencyKey": _text("idempotencyKey", 80, 8),
}
CHANGES = {
    **{key: http.trim for key in ("encounterId", "wardName", "bedLabel", "componentCode",
                                  "priority", "clinicalIndication", "notes", "idempotencyKey")},
    "quantity": to_number,
}
REASON = {"reason": _text("reason", 1000, 3, optional=False)}

PAGE, PAGE_CHANGES = http.page_fields()
LIST = {
    "status": http.one_of_field("status", REQUEST_STATUSES, optional=True),
    "patientId": http.uuid_field("patientId", optional=True),
    "componentCode": _text("componentCode", 60),
    "bloodGroup": http.one_of_field("bloodGroup", BLOOD_GROUPS, optional=True),
    "priority": _text("priority", 60),
    "departmentId": http.uuid_field("departmentId", optional=True),
    "doctorUserId": http.uuid_field("doctorUserId", optional=True),
    "bloodBankId": http.uuid_field("bloodBankId", optional=True),
    **{key: Field(*http.iso_date(key), optional=True)
       for key in ("requiredFrom", "requiredTo", "createdFrom", "createdTo")},
    **PAGE,
}
