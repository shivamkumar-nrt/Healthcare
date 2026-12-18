"""Request validation schemas for the blood-bank inventory."""

from app.core import dto
from app.core.blood_bank import http
from app.core.blood_bank.constants import BLOOD_GROUPS, COMPONENT_STATUSES
from app.core.dto import Field

_page_fields, _page_changes = http.page_fields(60, False)
QUERY = {
    "bloodBankId": http.uuid_field("bloodBankId", optional=True),
    "componentCode": http.optional_text("componentCode", 60),
    "bloodGroup": http.one_of_field("bloodGroup", BLOOD_GROUPS, optional=True),
    "status": http.one_of_field("status", COMPONENT_STATUSES, optional=True),
    "expiresFrom": Field(*http.iso_date("expiresFrom"), optional=True),
    "expiresTo": Field(*http.iso_date("expiresTo"), optional=True),
    "nearExpiry": Field(*dto.boolean("nearExpiry"), optional=True),
    **_page_fields,
}
QUERY_CHANGES = {
    **_page_changes,
    "nearExpiry": lambda v: {"true": True, "false": False}.get(v, v) if isinstance(v, str) else v,
}
SUMMARY_QUERY = {"bloodBankId": http.uuid_field("bloodBankId", optional=True)}
QUARANTINE = {"reason": Field(*dto.string("reason", 1000, 3))}


def location_fields(cleared: bool) -> dict:
    return {"storageLocationId": http.uuid_field("storageLocationId", cleared)}
