"""Blood bank transfers request validation schemas."""

from app.core import dto
from app.core.blood_bank import http
from app.core.blood_bank.constants import TRANSFER_STATUSES
from app.core.dto import Field

MAX_ITEMS = 100  # a courier box, not a warehouse


def _component_ids(optional: bool = False) -> Field:
    """@IsArray @ArrayMinSize(1) @ArrayMaxSize @ArrayUnique @IsUUID(each)."""
    each, at_most, is_array = dto.uuid_list("componentIds", MAX_ITEMS)
    unique = (lambda v: isinstance(v, list)
              and all(x not in v[i + 1:] for i, x in enumerate(v)),
              "All componentIds's elements must be unique")
    at_least = (lambda v: isinstance(v, list) and len(v) >= 1,
                "componentIds must contain at least 1 elements")
    return Field(each, unique, at_most, at_least, is_array, optional=optional)


_page_fields, PAGE_CHANGES = http.page_fields()
QUERY = {
    "status": http.one_of_field("status", TRANSFER_STATUSES, optional=True),
    "sourceBloodBankId": http.uuid_field("sourceBloodBankId", optional=True),
    "destinationBloodBankId": http.uuid_field("destinationBloodBankId", optional=True),
    "from": Field(*http.iso_date("from"), optional=True),
    "to": Field(*http.iso_date("to"), optional=True),
    **_page_fields,
}
TEXT = {
    "reason": http.optional_text("reason", 60),
    "remarks": http.optional_text("remarks", 2000),
}
CHANGES = {"reason": http.trim, "remarks": http.trim}
CREATE_FIELDS = {
    "sourceBloodBankId": http.uuid_field("sourceBloodBankId"),
    "destinationBloodBankId": http.uuid_field("destinationBloodBankId"),
    "componentIds": _component_ids(),
    **TEXT,
}
UPDATE_FIELDS = {
    "destinationBloodBankId": http.uuid_field("destinationBloodBankId", optional=True),
    "componentIds": _component_ids(optional=True),
    **TEXT,
}
APPROVE_FIELDS = {"remarks": TEXT["remarks"]}
REJECT_FIELDS = {"reason": Field(*dto.string("reason", 2000, 3))}
RECEIVE_FIELDS = {
    "storageLocationId": http.uuid_field("storageLocationId", optional=True),
    "items": Field(*dto.object_list("items", MAX_ITEMS), optional=True, items={
        "componentId": http.uuid_field("componentId"),
        "accept": Field(*dto.boolean("accept")),
    }),
}
