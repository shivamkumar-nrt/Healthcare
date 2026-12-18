"""Request validation schemas for the lab (DTO field rules)."""

import re

from app.core.dto import Field, boolean, integer, number, one_of, string, uuid_value
from app.core.iso8601 import date_string
from app.common.pipes.validation import is_email

PRIORITIES = ("Routine", "Urgent", "STAT")
PAYMENT_STATUSES = ("Paid", "Pending", "Partial")
ORDER_STATUSES = ("Pending", "Sample Collected", "Processing", "Completed", "Report Ready",
                  "Report Sent", "Delivered", "Cancelled")
SAMPLE_STATUSES = ("Pending Collection", "Collected", "In Transit", "Received at Lab",
                   "Processing", "Completed", "Rejected")
SITES = ("In-Clinic", "Home Collection", "External Lab")


# -- DTOs --

def _optional(*rules) -> Field:
    return Field(*rules, optional=True)


def _matches(key: str, pattern: str, message: str | None = None) -> tuple:
    compiled = re.compile(pattern, re.ASCII)
    return ((lambda v: isinstance(v, str) and bool(compiled.fullmatch(v)),
             message or f"{key} must match /^{pattern}$/ regular expression"),)


def _is_list(key: str) -> tuple:
    return ((lambda v: isinstance(v, list), f"{key} must be an array"),)


def _nested(key: str) -> tuple:
    return (
        (lambda v: isinstance(v, list), f"{key} must be an array"),
        (lambda v: v is None or isinstance(v, (list, dict)),
         f"each value in nested property {key} must be either object or array"),
    )


def _strings(key: str) -> tuple:
    return (lambda v: all(isinstance(x, str) for x in (v if isinstance(v, list) else [v])),
            f"each value in {key} must be a string")


def _test_ids(key: str) -> tuple:
    return (
        _strings(key),
        (lambda v: isinstance(v, list) and len(v) >= 1, f"{key} must contain at least 1 elements"),
        *_is_list(key),
    )


PARAMETER_FIELDS = {
    "name": Field(*string("name", 255, 1)),
    "unit": Field(*string("unit", 80)),
    "refRangeMale": Field(*string("refRangeMale", 120)),
    "refRangeFemale": Field(*string("refRangeFemale", 120)),
}
TEST_FIELDS = {
    "name": Field(*string("name", 255, 2)),
    "shortName": Field(*string("shortName", 40, 2)),
    "category": Field(*string("category", 120)),
    "department": Field(*string("department", 120)),
    "sampleType": Field(*string("sampleType", 120)),
    "sampleVolume": Field(*string("sampleVolume", 80)),
    "containerType": Field(*string("containerType", 255)),
    "price": Field(*number("price", 0, decimals=None)),
    "cost": Field(*number("cost", 0, decimals=None)),
    "tatHours": Field(*integer("tatHours", 0, 8760)),
    "instructions": _optional(*string("instructions", 5000)),
    "isActive": _optional(*boolean("isActive")),
    "isPanel": _optional(*boolean("isPanel")),
    "panelTests": _optional(
        _strings("panelTests"),
        (lambda v: isinstance(v, list) and len(v) <= 100,
         "panelTests must contain no more than 100 elements"),
        *_is_list("panelTests")),
    "homeCollection": _optional(*boolean("homeCollection")),
    "fastingRequired": _optional(*boolean("fastingRequired")),
    "reportFormat": _optional(*one_of("reportFormat", ("Numeric", "Descriptive", "Image"))),
    "parameters": Field(*_nested("parameters"), items=PARAMETER_FIELDS),
    "taxRateId": _optional(*uuid_value("taxRateId")),
}
TEST_STATUS_FIELDS = {"isActive": Field(*boolean("isActive"))}

LINE_TEST_ID = r"[A-Z]{2,6}-[\w-]+"
ORDER_FIELDS = {
    "patientId": Field(*uuid_value("patientId")),
    "doctorId": Field(*uuid_value("doctorId")),
    "consultationId": _optional(*string("consultationId", 120)),
    "admissionId": _optional(*uuid_value("admissionId")),
    "branchId": _optional(*uuid_value("branchId")),
    "orderDate": _optional(*date_string("orderDate")),
    "priority": _optional(*one_of("priority", PRIORITIES)),
    "tests": Field(
        (lambda v: isinstance(v, list) and len(v) >= 1, "Select at least one lab test"),
        *_nested("tests"),
        items={"testId": Field(*_matches("testId", LINE_TEST_ID))}),
    "discount": _optional(*number("discount", 0, decimals=None)),
    "paymentStatus": _optional(*one_of("paymentStatus", PAYMENT_STATUSES)),
    "notes": _optional(*string("notes", 5000)),
    "clinicalNotes": _optional(*string("clinicalNotes", 5000)),
}
ACKNOWLEDGE_FIELDS = {"note": _optional(*string("note", 500))}
ORDER_STATUS_FIELDS = {
    "status": Field(*one_of("status", ORDER_STATUSES)),
    "labObservations": _optional(*string("labObservations", 4000)),
}
SAMPLE_STATUS_FIELDS = {
    "status": Field(*one_of("status", SAMPLE_STATUSES)),
    "collectionSite": _optional(*one_of("collectionSite", SITES)),
    "collectedBy": _optional(*string("collectedBy", 255)),
    "temperature": _optional(*string("temperature", 40)),
    "volume": _optional(*string("volume", 40)),
    "notes": _optional(*string("notes", 5000)),
    "rejectionReason": _optional(*string("rejectionReason", 2000)),
}
RESULT_FIELDS = {
    "tests": Field(*_nested("tests"), items={
        "testId": Field(*_matches("testId", LINE_TEST_ID)),
        "results": Field(*_nested("results"), items={
            "paramName": Field(*string("paramName", 255, 1)),
            "value": Field(*string("value", 255))}),
    }),
    "labObservations": _optional(*string("labObservations", 4000)),
}
VERIFY_FIELDS = {"testIds": _optional(_strings("testIds"), *_is_list("testIds"))}
LINK_FIELDS = {
    "documentId": Field(*uuid_value("documentId")),
    "testIds": Field(*_test_ids("testIds")),
    "externalLabName": _optional(*string("externalLabName", 160)),
    "reportDate": _optional(*date_string("reportDate")),
}
OUTSIDE_FIELDS = {
    "testIds": Field(*_test_ids("testIds")),
    "externalLabName": _optional(*string("externalLabName", 160)),
}
_RECIPIENTS = ("patient", "doctor")
SEND_FIELDS = {"recipients": _optional(
    (lambda v: all(x in _RECIPIENTS for x in (v if isinstance(v, list) else [v])),
     "each value in recipients must be one of the following values: patient, doctor"),
    (lambda v: isinstance(v, list) and len(v) <= 2,
     "recipients must contain no more than 2 elements"),
    *_is_list("recipients"))}
_LOGO = re.compile(
    r"(data:image/(png|jpe?g);base64,[A-Za-z0-9+/=]+|/public/uploads/[A-Za-z0-9._-]+)?")
SETTINGS_FIELDS = {
    "reportColor": Field(
        *_matches("reportColor", r"#[0-9a-fA-F]{6}",
                  "Report colour must be a hex colour like #fdc82f"),
        (lambda v: isinstance(v, str), "reportColor must be a string")),
    "labName": _optional(*string("labName", 150)),
    "logoUrl": _optional(
        (lambda v: isinstance(v, str) and bool(_LOGO.fullmatch(v)),
         "Logo must be a PNG or JPG image"),
        *string("logoUrl", 1_000_000)),
    "showWatermark": _optional(*boolean("showWatermark")),
    "labEmail": _optional(
        (lambda v: isinstance(v, str) and len(v) <= 255,
         "labEmail must be shorter than or equal to 255 characters"),
        (is_email, "Enter a valid lab email address")),
    "labPhone": _optional(
        (lambda v: isinstance(v, str) and bool(re.fullmatch(r"[+0-9()\-\s]{6,32}", v)),
         "Enter a valid lab contact number")),
}
