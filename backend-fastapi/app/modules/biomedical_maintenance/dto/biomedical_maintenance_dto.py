"""Request validation schemas for preventive maintenance and calibration."""

from app.core import biomedical as bme
from app.core.biomedical_rules import RESULTS
from app.core.dto import (
    Field,
    boolean,
    integer,
    object_list,
    one_of,
    string,
    string_list,
    uuid_value,
)
from app.core.jsnum import to_number


def _text(key: str, maximum: int) -> Field:
    return Field(*string(key, maximum), optional=True)


def _id(key: str) -> Field:
    return Field(*uuid_value(key), optional=True)


PAGING = {
    "page": Field(*integer("page", 1), optional=True),
    "limit": Field(*integer("limit", 1, 100), optional=True),
}
PAGING_CHANGES = {"page": to_number, "limit": to_number}
PM_QUERY = {
    "branchId": _id("branchId"), "equipmentId": _id("equipmentId"),
    "due": Field(*one_of("due", ("Overdue", "Due", "All")), optional=True), **PAGING,
}
PM_QUERY_CHANGES = {"branchId": bme.empty_to_undefined, "equipmentId": bme.empty_to_undefined,
                    "due": bme.empty_to_undefined, **PAGING_CHANGES}
CHECKLIST = Field(*string_list("checklist", 30, 200), optional=True)
UPDATE_SCHEDULE = {
    "title": Field(*string("title", 160, 3)),
    "intervalDays": Field(*integer("intervalDays", 1, 1825)),
    "checklist": CHECKLIST,
    "nextDueDate": Field(*bme.date_strict("nextDueDate")),
    "isActive": Field(*boolean("isActive")),
}
CREATE_SCHEDULE = {
    "equipmentId": Field(*uuid_value("equipmentId")),
    **{k: v for k, v in UPDATE_SCHEDULE.items() if k != "isActive"},
}
SCHEDULE_CHANGES = {"title": bme.trim, "checklist": bme.trim_list}
RESULT_ITEM = {
    "item": Field(*string("item", 200, 1)),
    "ok": Field(*boolean("ok")),
    "remark": _text("remark", 300),
}
RESULT_CHANGES = {"item": bme.trim, "remark": bme.empty_to_null}
VISIT = {
    "doneOn": Field(*bme.date_strict("doneOn")),
    "doneByName": _text("doneByName", 120),
    "vendorId": _id("vendorId"),
    "result": Field(*one_of("result", RESULTS)),
    "checklistResults": Field(*object_list("checklistResults", 30), optional=True,
                              items=RESULT_ITEM),
    "notes": _text("notes", 1000),
    "nextDueDate": Field(*bme.date_strict("nextDueDate"), optional=True),
    "reportFileId": _id("reportFileId"),
}


def _results(value):
    """The checklist rows are class instances too, so their own transforms run."""
    if isinstance(value, dict):
        return bme.prepare(value, RESULT_CHANGES)
    if isinstance(value, list):
        return [bme.prepare(item, RESULT_CHANGES) if isinstance(item, dict) else item
                for item in value]
    return value


VISIT_CHANGES = {
    "doneByName": bme.empty_to_null, "vendorId": bme.empty_to_null, "notes": bme.empty_to_null,
    "nextDueDate": bme.empty_to_undefined, "reportFileId": bme.empty_to_null,
    "checklistResults": _results,
}
CALIBRATION_QUERY = {
    "branchId": _id("branchId"),
    "state": Field(*one_of("state", ("Expired", "Expiring", "Valid", "Never", "Attention")),
                   optional=True), **PAGING,
}
CALIBRATION_QUERY_CHANGES = {"branchId": bme.empty_to_undefined, "state": bme.empty_to_undefined,
                             **PAGING_CHANGES}
EQUIPMENT_QUERY = {"equipmentId": Field(*uuid_value("equipmentId"))}
CALIBRATION = {
    "equipmentId": Field(*uuid_value("equipmentId")),
    "calibratedOn": Field(*bme.date_strict("calibratedOn")),
    "validUntil": Field(*bme.date_strict("validUntil"), optional=True),
    "vendorId": _id("vendorId"),
    "agencyName": _text("agencyName", 200),
    "certificateNumber": _text("certificateNumber", 80),
    "result": Field(*one_of("result", RESULTS)),
    "notes": _text("notes", 1000),
    "certificateFileId": _id("certificateFileId"),
}
CALIBRATION_CHANGES = {
    "validUntil": bme.empty_to_undefined, "vendorId": bme.empty_to_null,
    "agencyName": bme.empty_to_null, "certificateNumber": bme.empty_to_null,
    "notes": bme.empty_to_null, "certificateFileId": bme.empty_to_null,
}
