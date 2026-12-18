"""Request validation schema for blood units (the list query)."""

from app.core.blood_bank import http
from app.core.blood_bank.constants import BLOOD_GROUPS, UNIT_STATUSES
from app.core.dto import Field

_PAGE_FIELDS, QUERY_CHANGES = http.page_fields(60, False)
# class-validator reports the DTO's own fields before those of its page base class.
QUERY = {
    "bloodBankId": http.uuid_field("bloodBankId", optional=True),
    "bloodGroup": http.one_of_field("bloodGroup", BLOOD_GROUPS, optional=True),
    "status": http.one_of_field("status", UNIT_STATUSES, optional=True),
    "donorId": http.uuid_field("donorId", optional=True),
    "from": Field(*http.iso_date("from"), optional=True),
    "to": Field(*http.iso_date("to"), optional=True),
    **_PAGE_FIELDS,
}
