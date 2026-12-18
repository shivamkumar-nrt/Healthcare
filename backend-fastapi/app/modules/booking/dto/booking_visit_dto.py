"""create-visit.dto.ts and edit-visit.dto.ts."""

import re

from app.core.dto import (Field, boolean, check, enum_of, integer, number, object_list, one_of,
                          string, uuid_value)
from app.core.jsnum import to_number
from app.modules.booking.dto.booking_iso_rule_dto import iso_date

TIMING_MODES = ("sequential", "parallel", "independent")
SESSION_TYPES = ("OPD", "Surgery", "Teleconsultation", "Procedure")
KINDS = ("catalog", "package-sitting")
_TIME = r"^([01]\d|2[0-3]):[0-5]\d$"


def _optional(*rules, **kwargs) -> Field:
    return Field(*rules, optional=True, **kwargs)


def _time(key: str) -> Field:
    test = lambda v: isinstance(v, str) and bool(re.fullmatch(_TIME[1:-1], v, re.ASCII))
    return Field((test, f"{key} must match /{_TIME}/ regular expression"))


def _nested(key: str) -> Field:
    return _optional((lambda v: isinstance(v, (dict, list)),
                      f"nested property {key} must be either object or array"), items=None)


LINE = {
    "procedureCatalogId": _optional(*uuid_value("procedureCatalogId")),
    "name": _optional(*string("name", 200)),
    "quantity": _optional(*integer("quantity", 1, 999)),
    "unitPrice": _optional(*number("unitPrice", 0, 99999999)),
}
_SERVICES = _optional(*object_list("services", 50), items=LINE)
CONSULT = {
    "doctorId": Field(*uuid_value("doctorId")),
    "departmentId": Field(*uuid_value("departmentId")),
    "branchId": Field(*uuid_value("branchId")),
    "appointmentDate": Field(*iso_date("appointmentDate")),
    "startTime": _time("startTime"),
    "durationMinutes": _optional(*integer("durationMinutes", 5, 240)),
    "visitType": _optional(*enum_of("visitType", SESSION_TYPES)),
    "consultType": _optional(*string("consultType", 120)),
    "reason": _optional(*string("reason", 1000)),
    "notes": _optional(*string("notes", 2000)),
    "services": _SERVICES,
}
PROCEDURE = {
    "kind": Field(*one_of("kind", KINDS)),
    "branchId": Field(*uuid_value("branchId")),
    "therapistId": _optional(*uuid_value("therapistId")),
    "consultantId": _optional(*uuid_value("consultantId")),
    "procedureId": _optional(*uuid_value("procedureId")),
    "scheduledDate": Field(*iso_date("scheduledDate")),
    "scheduledTime": _time("scheduledTime"),
    "durationMinutes": Field(*integer("durationMinutes", 5)),
    "roomId": _optional(*uuid_value("roomId")),
    "roomLabel": _optional(*string("roomLabel", 120)),
    "patientPackageId": _optional(*uuid_value("patientPackageId")),
    "specialInstructions": _optional(*string("specialInstructions", 2000)),
    "therapistFeeType": _optional(*string("therapistFeeType", 120)),
    "services": _SERVICES,
}
CREATE = {
    "patientId": Field(*uuid_value("patientId")),
    "timingMode": _optional(*one_of("timingMode", TIMING_MODES)),
    "gapOverride": _optional(*boolean("gapOverride")),
    "sendConfirmation": _optional(*boolean("sendConfirmation")),
    "clientRequestId": _optional(*string("clientRequestId", 64)),
    "consult": _nested("consult"),
    "procedure": _nested("procedure"),
}
CREATE["consult"].items = CONSULT
CREATE["procedure"].items = PROCEDURE
# class-validator reports a class's own properties before the inherited ones.
UPDATE = {"cancelReason": _optional(*string("cancelReason", 500)), **CREATE}


def _numbers(block: dict, keys: tuple) -> dict:
    """@Type(() => Number)."""
    return {k: to_number(v) if k in keys else v for k, v in block.items()}


def _block(block):
    if not isinstance(block, dict):
        return block
    block = _numbers(block, ("durationMinutes",))
    if isinstance(block.get("services"), list):
        block["services"] = [_numbers(line, ("quantity", "unitPrice"))
                             if isinstance(line, dict) else line for line in block["services"]]
    return block


def validate(body, fields: dict) -> dict:
    body = dict(body) if isinstance(body, dict) else {}
    for key in ("consult", "procedure"):
        if key in body:
            body[key] = _block(body[key])
    dto = check(body, fields)
    for key in ("consult", "procedure"):
        # A list passes the nested check but carries none of the block's properties.
        if isinstance(dto.get(key), list):
            dto[key] = {"branchId": None}
    return dto
