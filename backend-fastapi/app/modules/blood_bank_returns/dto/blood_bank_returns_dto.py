"""Request validation schemas for blood bank returns."""

from app.core.blood_bank import http
from app.core.blood_bank.constants import RETURN_OUTCOMES, RETURN_STATUSES
from app.core.dto import Field, string

PAGE_FIELDS, QUERY_CHANGES = http.page_fields()
# class-validator reports a subclass's fields before the inherited page fields.
QUERY_FIELDS = {
    "status": http.one_of_field("status", RETURN_STATUSES, optional=True),
    "issueId": http.uuid_field("issueId", optional=True),
    "requestId": http.uuid_field("requestId", optional=True),
    "componentId": http.uuid_field("componentId", optional=True),
    **PAGE_FIELDS,
}
FIELDS = {
    "issueId": http.uuid_field("issueId"),
    "reason": Field(*string("reason", 60, 1)),
    "condition": http.optional_text("condition", 2000),
    "remarks": http.optional_text("remarks", 2000),
}
CHANGES = {"reason": http.trim, "condition": http.trim, "remarks": http.trim}
EVALUATE = {
    "outcome": http.one_of_field("outcome", RETURN_OUTCOMES),
    "evaluation": Field(*string("evaluation", 4000, 3)),
    "disposalReasonCode": Field(*string("disposalReasonCode", 60, 1)),
    "disposalCategory": http.optional_text("disposalCategory", 60),
    "supportingFileId": http.uuid_field("supportingFileId", optional=True),
}
EVALUATE_CHANGES = {"evaluation": http.trim, "disposalReasonCode": http.trim,
                    "disposalCategory": http.trim}


def evaluate_fields(body) -> dict:
    fields = dict(EVALUATE)
    # @ValidateIf: the reason code is checked when it is needed or was sent at all.
    if isinstance(body, dict) and body.get("outcome") != "DISPOSAL_PENDING" \
            and "disposalReasonCode" not in body:
        del fields["disposalReasonCode"]
    return fields
