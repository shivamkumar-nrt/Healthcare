"""Request validation schemas for blood bank cross matches."""

from app.core import dto as rules
from app.core.blood_bank import http
from app.core.blood_bank.constants import CROSS_MATCH_STATUSES
from app.core.dto import Field

FIELDS = {
    "requestId": http.uuid_field("requestId"),
    "componentId": http.uuid_field("componentId"),
    "sampleReference": Field(*rules.string("sampleReference", 80, 1)),
}
RESULT = {
    "status": http.one_of_field("status", ("COMPATIBLE", "INCOMPATIBLE")),
    "remarks": http.optional_text("remarks", 2000),
}
CANCEL = {"reason": http.optional_text("reason", 1000)}

PAGE, PAGE_CHANGES = http.page_fields()
LIST = {
    "status": http.one_of_field("status", CROSS_MATCH_STATUSES, optional=True),
    **{key: http.uuid_field(key, optional=True)
       for key in ("requestId", "componentId", "patientId")},
    **PAGE,
}
