"""Request validation schema for pharmacy management."""

from app.core import dto
from app.core.nest_rules import uuid_value
from app.modules.pharmacy_management.entity.pharmacy_management_entity import MODES


def _optional(*rules) -> dto.Field:
    return dto.Field(*rules, optional=True)


GLOBAL = {
    "mode": dto.Field(*dto.one_of("mode", MODES)),
    "operatorId": _optional(*uuid_value("operatorId")),
}
BRANCH = {
    "branchId": dto.Field(*uuid_value("branchId")),
    "mode": _optional(*dto.one_of("mode", MODES)),
    "operatorId": _optional(*uuid_value("operatorId")),
}
SETTING = {
    # @ValidateNested alone: an absent object passes, anything that is not one does not.
    "global": _optional(
        (lambda v: isinstance(v, (dict, list)),
         "nested property global must be either object or array"),
    ),
    "branches": dto.Field(*dto.object_list("branches", 500), items=BRANCH),
}


def check_setting(body) -> dict:
    body = body if isinstance(body, dict) else {}
    nested = body.get("global")
    fields = dict(SETTING)
    if isinstance(nested, dict):
        fields["global"] = dto.Field(items=GLOBAL)
    elif "global" in body and nested is None:
        fields["global"] = dto.Field(*SETTING["global"].rules)
    return dto.check(body, fields)
