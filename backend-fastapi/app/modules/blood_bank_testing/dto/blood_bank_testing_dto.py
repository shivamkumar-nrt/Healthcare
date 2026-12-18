"""Request and query validation schemas for blood tests."""

from app.core import dto as rules
from app.core.blood_bank import http
from app.core.blood_bank.constants import BLOOD_TEST_RESULT_STATUSES
from app.core.dto import Field

RECORDABLE = ("ACCEPTABLE", "REACTIVE", "REJECTED")

_PAGE_FIELDS, QUERY_CHANGES = http.page_fields(60, False)
# class-validator reports the DTO's own fields before those of its page base class.
QUERY = {
    "unitId": http.uuid_field("unitId", optional=True),
    "testType": http.optional_text("testType", 60),
    "resultStatus": http.one_of_field("resultStatus", BLOOD_TEST_RESULT_STATUSES, optional=True),
    "performer": http.uuid_field("performer", optional=True),
    "from": Field(*http.iso_date("from"), optional=True),
    "to": Field(*http.iso_date("to"), optional=True),
    **_PAGE_FIELDS,
}

RECORD = {
    "unitId": http.uuid_field("unitId"),
    "testType": Field(*rules.string("testType", 60, 1)),
    "result": Field(*rules.string("result", 2000, 1)),
    "resultStatus": http.one_of_field("resultStatus", RECORDABLE),
    "remarks": http.optional_text("remarks", 2000),
    "labReference": http.optional_text("labReference", 80),
}
CHANGES = {key: http.trim for key in ("testType", "result", "remarks", "labReference")}
REASON = {"reason": Field(*rules.string("reason", 1000, 3))}
