"""Request validation schemas for blood bank components."""

from app.core import dto as rules
from app.core.blood_bank import http
from app.core.blood_bank.constants import BLOOD_GROUPS, COMPONENT_STATUSES
from app.core.dto import Field
from app.core.jsnum import to_number
from app.modules.blood_bank_components.entity.blood_bank_components_entity import MAX_COMPONENTS_PER_UNIT

_PAGE_FIELDS, QUERY_CHANGES = http.page_fields(60, False)
# class-validator reports the DTO's own fields before those of its page base class.
QUERY = {
    "bloodBankId": http.uuid_field("bloodBankId", optional=True),
    "unitId": http.uuid_field("unitId", optional=True),
    "componentCode": http.optional_text("componentCode", 60),
    "bloodGroup": http.one_of_field("bloodGroup", BLOOD_GROUPS, optional=True),
    "status": http.one_of_field("status", COMPONENT_STATUSES, optional=True),
    **_PAGE_FIELDS,
}

ITEM = {
    "componentCode": Field(*rules.string("componentCode", 60)),
    "volumeMl": http.int_field("volumeMl", 1, 5000),
    "storageLocationId": http.uuid_field("storageLocationId", optional=True),
}
ITEM_CHANGES = {"componentCode": http.trim, "volumeMl": to_number}

_MAXIMUM, _IS_ARRAY, _NESTED = rules.object_list("components", MAX_COMPONENTS_PER_UNIT)
_MINIMUM = (lambda v: isinstance(v, list) and len(v) >= 1,
            "components must contain at least 1 elements")
PROCESS = {
    "unitId": http.uuid_field("unitId"),
    "components": Field(_MAXIMUM, _MINIMUM, _IS_ARRAY, _NESTED, items=ITEM),
}


def items(value):
    if not isinstance(value, list):
        return value
    return [http.prepare(v, ITEM_CHANGES) if isinstance(v, dict) else v for v in value]
