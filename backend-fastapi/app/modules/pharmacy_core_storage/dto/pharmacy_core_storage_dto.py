"""Request validation schemas for storage locations and shelf assignment."""

import re

from app.core.dto import Field, boolean, number, one_of, string, uuid_value
from app.core.jsnum import to_number
from app.modules.pharmacy_core_storage.entity.pharmacy_core_storage_entity import NODE_TYPES

_CODE_MESSAGE = ("Use letters, digits or a dot. The hyphen separates levels in the printed code,"
                 " so it cannot appear inside one.")


def _opt(rules) -> Field:
    return Field(*rules, optional=True)


_CODE = ((lambda v: isinstance(v, str) and bool(re.fullmatch(r"[A-Za-z0-9.]+", v)), _CODE_MESSAGE),
         *string("code", 20, 1))
_TAIL = {
    "isRefrigerated": _opt(boolean("isRefrigerated")),
    "minCelsius": _opt(number("minCelsius", -40, 60)),
    "maxCelsius": _opt(number("maxCelsius", -40, 60)),
}
CREATE = {
    "branchId": Field(*uuid_value("branchId")),
    "parentId": _opt(uuid_value("parentId")),
    "nodeType": Field(*one_of("nodeType", NODE_TYPES)),
    "code": Field(*_CODE),
    "name": Field(*string("name", 160, 1)),
    **_TAIL,
    "notes": _opt(string("notes", 500)),
}
UPDATE = {
    "parentId": _opt(uuid_value("parentId")),
    "code": _opt(_CODE),
    "name": _opt(string("name", 160, 1)),
    **_TAIL,
    "isActive": _opt(boolean("isActive")),
    "notes": _opt(string("notes", 500)),
}
QUERY = {"branchId": _opt(uuid_value("branchId")),
         "includeInactive": _opt(boolean("includeInactive"))}
ASSIGN = {"storageLocationId": _opt(uuid_value("storageLocationId"))}


def transform(body: dict) -> dict:
    """@Type(() => Boolean) / @Type(() => Number): "false" is true, as in NestJS."""
    body = dict(body)
    for key in ("isRefrigerated", "isActive"):
        value = body.get(key)
        if value is not None:
            body[key] = True if isinstance(value, (list, dict)) else bool(value)
    for key in ("minCelsius", "maxCelsius"):
        if body.get(key) is not None:
            body[key] = to_number(body[key])
    return body
