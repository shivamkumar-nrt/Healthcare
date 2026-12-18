"""Request validation schemas for donor screenings."""

from app.core.blood_bank import http
from app.core.dto import Field

RECORDABLE_RESULTS = ("ACCEPTABLE", "REACTIVE", "REJECTED")
FIELDS = {
    "donorId": http.uuid_field("donorId"),
    "bloodBankId": http.uuid_field("bloodBankId"),
    "testType": http.required_text("testType", 60),
    "sampleId": http.optional_text("sampleId", 80),
    "screenedAt": Field(*http.iso_date("screenedAt"), optional=True),
    "remarks": http.optional_text("remarks", 2000),
}
CHANGES = {"testType": http.upper_trim, "sampleId": http.trim, "remarks": http.trim}
RESULT_FIELDS = {
    "resultStatus": http.one_of_field("resultStatus", RECORDABLE_RESULTS),
    "result": http.optional_text("result", 2000),
    "sampleId": http.optional_text("sampleId", 80),
    "remarks": http.optional_text("remarks", 2000),
}
RESULT_CHANGES = {key: http.trim for key in ("result", "sampleId", "remarks")}
CANCEL_FIELDS = {"reason": http.required_text("reason", 2000)}
CANCEL_CHANGES = {"reason": http.trim}
