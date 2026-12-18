"""Request validation schemas for blood bank reservations."""

from app.core import dto as rules
from app.core.blood_bank import http
from app.core.blood_bank.constants import RESERVATION_STATUSES
from app.core.dto import Field

FIELDS = {key: http.uuid_field(key) for key in ("requestId", "componentId", "crossMatchId")}
RELEASE = {"reason": Field(*rules.string("reason", 1000, 3))}

PAGE, PAGE_CHANGES = http.page_fields()
LIST = {
    "status": http.one_of_field("status", RESERVATION_STATUSES, optional=True),
    **{key: http.uuid_field(key, optional=True)
       for key in ("requestId", "componentId", "patientId")},
    **PAGE,
}
