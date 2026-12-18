"""Request validation schemas for reports."""

from app.core.dto import Field, integer, one_of, string, uuid_value
from app.core.iso_dates import rule as iso_date
from app.modules.reports.entity.reports_entity import PERIODS, REPORT_TYPES


def _text(key: str) -> Field:
    return Field((lambda v: isinstance(v, str), f"{key} must be a string"), optional=True)


def _optional(rules: tuple) -> Field:
    return Field(*rules, optional=True)


ANALYTICS_FIELDS = {
    "report": _optional(one_of("report", REPORT_TYPES)),
    "tab": _optional(one_of("tab", REPORT_TYPES)),
    "period": _optional(one_of("period", PERIODS)),
    "dateFrom": _optional(iso_date("dateFrom")),
    "dateTo": _optional(iso_date("dateTo")),
    "branchId": _optional(uuid_value("branchId")),
    "departmentId": _optional(uuid_value("departmentId")),
    "doctorId": _optional(uuid_value("doctorId")),
    "patientId": _optional(uuid_value("patientId")),
    "status": _text("status"),
    "paymentMethod": _text("paymentMethod"),
    "search": _text("search"),
}
# A DTO's own fields report first, then the inherited ones from the root class down.
_PAGE_FIELDS = {
    "page": _optional(integer("page", 1)),
    "limit": _optional(integer("limit", 1, 100)),
    "sortBy": _text("sortBy"),
    "sortOrder": _optional(one_of("sortOrder", ("ASC", "DESC"))),
}
DETAILS_FIELDS = {**_PAGE_FIELDS, **ANALYTICS_FIELDS}
EXPORT_FIELDS = {"format": _optional(one_of("format", ("csv", "pdf"))), **ANALYTICS_FIELDS,
                 **_PAGE_FIELDS}


def _object(key: str) -> Field:
    return Field((lambda v: isinstance(v, dict), f"{key} must be an object"), optional=True)


THREAD_FIELDS = {"title": _optional(string("title", 160)), "filters": _object("filters")}
MESSAGE_FIELDS = {"question": Field(*string("question", 2000, 2)), "filters": _object("filters")}
