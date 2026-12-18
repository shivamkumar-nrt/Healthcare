"""Small NestJS rules shared by the staff-side modules."""

import re

from app.core import dto
from app.common.filters.errors import bad_request

# validator 13 `isUUID` (all versions): stricter than a plain 8-4-4-4-12 test.
_UUID = re.compile(
    r"[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
    r"|0{8}-0{4}-0{4}-0{4}-0{12}|f{8}-f{4}-f{4}-f{4}-f{12}", re.IGNORECASE)


def is_uuid4122(value) -> bool:
    return isinstance(value, str) and bool(_UUID.fullmatch(value))


def uuid_value(key: str) -> tuple:
    """@IsUUID()."""
    return ((is_uuid4122, f"{key} must be a UUID"),)


def params_dto(**values) -> None:
    """A params class whose fields are all @IsUUID()."""
    dto.check(values, {name: dto.Field(*uuid_value(name)) for name in values})


def parse_uuid_pipe(value: str) -> str:
    """ParseUUIDPipe."""
    if not re.fullmatch(r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}",
                        value):
        raise bad_request("Validation failed (uuid is expected)")
    return value


def query_object(request) -> dict:
    """@Query() as an object: a repeated key is a list."""
    found: dict = {}
    for key, value in request.query_params.multi_items():
        if key in found:
            found[key] = [*found[key], value] if isinstance(found[key], list) else [found[key], value]
        else:
            found[key] = value
    return found
