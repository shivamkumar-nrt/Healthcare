"""procedure-record.dto.ts."""

from app.core import dto
from app.core.iso8601 import date_string


def _text(key: str, maximum: int | None = None) -> dto.Field:
    if maximum is None:
        return dto.Field((lambda v: isinstance(v, str), f"{key} must be a string"), optional=True)
    return dto.Field(*dto.string(key, maximum), optional=True)


def _uuid(key: str, optional: bool = True) -> dto.Field:
    return dto.Field(*dto.uuid_value(key), optional=optional)


def _date(key: str) -> dto.Field:
    return dto.Field(*date_string(key), optional=True)


def _object(key: str) -> dto.Field:
    return dto.Field((lambda v: isinstance(v, dict), f"{key} must be an object"), optional=True)


def _strings(key: str) -> dto.Field:
    return dto.Field(
        (lambda v: all(isinstance(e, str) for e in (v if isinstance(v, list) else [v])),
         f"each value in {key} must be a string"),
        (lambda v: isinstance(v, list), f"{key} must be an array"),
        optional=True)


def _nested(key: str, items: dict) -> dto.Field:
    return dto.Field(
        (lambda v: isinstance(v, list), f"{key} must be an array"),
        (lambda v: isinstance(v, (list, dict)),
         f"each value in nested property {key} must be either object or array"),
        optional=True, items=items)


def _choice(key: str, values: tuple) -> dto.Field:
    return dto.Field(*dto.one_of(key, values), optional=True)


_CONSUMABLE = {
    "productName": dto.Field(*dto.string("productName", 160)),
    "qty": dto.Field(*dto.integer("qty", 0)),
    "batchNo": _text("batchNo", 80),
    "expiry": _date("expiry"),
    "openedById": _uuid("openedById"),
    "verifiedById": _uuid("verifiedById"),
    "consumableId": _uuid("consumableId"),
    "unitCost": dto.Field(*dto.number("unitCost", 0, None, None), optional=True),
}

_EQUIPMENT = {
    "equipmentId": _uuid("equipmentId", optional=False),
    "label": dto.Field(*dto.string("label", 160)),
}

_EDITABLE = {
    "procedureScheduledCaseId": _uuid("procedureScheduledCaseId"),
    "appointmentId": _uuid("appointmentId"),
    "recordDate": _date("recordDate"),
    "treatingDoctorId": _uuid("treatingDoctorId"),
    "performedByStaffId": _uuid("performedByStaffId"),
    "assistedByStaffId": _uuid("assistedByStaffId"),
    "diagnosis": _strings("diagnosis"),
    "areaTreated": _strings("areaTreated"),
    "concernZones": dto.Field(*dto.string_list("concernZones", 30, 80), optional=True),
    "patientExpectation": _text("patientExpectation", 2000),
    "treatmentsTried": _text("treatmentsTried", 1000),
    "timelineDriver": _text("timelineDriver", 300),
    "fitzpatrickType": _choice("fitzpatrickType", ("I", "II", "III", "IV", "V", "VI", "")),
    "glogauType": _choice("glogauType", ("I", "II", "III", "IV", "")),
    "attachedReports": _text("attachedReports", 1000),
    "areaFindings": _text("areaFindings", 4000),
    "screeningFlags": _object("screeningFlags"),
    "preNotes": _text("preNotes"),
    "preFlags": _object("preFlags"),
    "procedureDetails": _object("procedureDetails"),
    "immediateResponse": _object("immediateResponse"),
    "postNotes": _text("postNotes"),
    "postFlags": _object("postFlags"),
    "followUpPlan": _text("followUpPlan"),
    "consumables": _nested("consumables", _CONSUMABLE),
    "equipmentUsed": _nested("equipmentUsed", _EQUIPMENT),
}

CREATE = {
    "patientId": _uuid("patientId", optional=False),
    "procedureCategory": dto.Field(*dto.string("procedureCategory", 80)),
    **_EDITABLE,
}
UPDATE = {"procedureCategory": _text("procedureCategory", 80), **_EDITABLE}
SIGN_DOCTOR = {"decision": dto.Field(*dto.one_of("decision", ("approved", "not_required")))}
AMEND = {"summary": dto.Field(*dto.string("summary", 500))}
BOOKING_CONTEXT = {
    "patientId": _uuid("patientId", optional=False),
    "date": _date("date"),
    "scheduledCaseId": _uuid("scheduledCaseId"),
    "recordId": _uuid("recordId"),
}


def _case_ids(value) -> bool:
    values = value if isinstance(value, list) else [value]
    return all(isinstance(v, str) and dto.is_uuid(v) for v in values)


CASE_SUMMARIES = {
    "caseIds": dto.Field(
        (_case_ids, "each value in caseIds must be a UUID"),
        (lambda v: isinstance(v, list) and len(v) <= 100,
         "caseIds must contain no more than 100 elements"),
        (lambda v: isinstance(v, list) and len(v) >= 1,
         "caseIds must contain at least 1 elements"),
        (lambda v: isinstance(v, list), "caseIds must be an array"),
    ),
}

# Fields only the "Today's Consultation" step may write.
CONSULTATION_STEP_FIELDS = (
    "concernZones", "patientExpectation", "treatmentsTried", "timelineDriver", "glogauType",
    "attachedReports", "areaFindings", "screeningFlags",
)
