"""Request validation for pharmacy admin; role and user schemas are the shared ones."""

import re

from app.core import dto
from app.modules.roles.dto.roles_dto import CREATE as CREATE_ROLE
from app.modules.roles.dto.roles_dto import UPDATE as UPDATE_ROLE
from app.modules.users.dto.users_s_dto import CREATE_USER, UPDATE_STATUS, UPDATE_USER

__all__ = ["CREATE_ROLE", "UPDATE_ROLE", "CREATE_USER", "UPDATE_STATUS", "UPDATE_USER",
           "PHARMACY_IDS", "check_ids"]

# @IsUUID() of validator 13: a version and variant, or the nil or max UUID.
_UUID = re.compile(
    r"[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
    r"|0{8}-0{4}-0{4}-0{4}-0{12}|f{8}-f{4}-f{4}-f{4}-f{12}", re.IGNORECASE)


def _is_uuid(value) -> bool:
    return isinstance(value, str) and bool(_UUID.fullmatch(value))


PHARMACY_IDS = {"pharmacyIds": dto.Field(
    (lambda v: all(_is_uuid(x) for x in (v if isinstance(v, list) else [v])),
     "each value in pharmacyIds must be a UUID"),
    (lambda v: isinstance(v, list) and len(v) <= 200,
     "pharmacyIds must contain no more than 200 elements"),
    (lambda v: isinstance(v, list), "pharmacyIds must be an array"),
)}


def check_ids(**values) -> None:
    """Every named path parameter must be a UUID."""
    dto.check(values, {name: dto.Field((_is_uuid, f"{name} must be a UUID")) for name in values})
