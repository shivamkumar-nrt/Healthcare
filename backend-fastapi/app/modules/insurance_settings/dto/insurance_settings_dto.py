"""Integration settings request validation schemas."""

from app.core import dto
from app.core.insurance import bool_field, in_field, text_field, uuid_field


def _https(key: str, message: str) -> dto.Field:
    def secure(value) -> bool:
        return isinstance(value, str) and (
            value == "" or (value.startswith("https://") and len(value) > 8
                            and not any(c.isspace() for c in value)))

    return dto.Field((secure, message), *dto.string(key, 300), optional=True)


PMJAY_FIELDS = {
    "branchId": uuid_field("branchId"),
    "mode": in_field("mode", ("SIMULATION", "LIVE")),
    "hospitalEmpanelmentId": text_field("hospitalEmpanelmentId", 60, optional=True),
    "bisBaseUrl": _https("bisBaseUrl", "BIS base URL must start with https://"),
    "tokenUrl": _https("tokenUrl", "Token URL must start with https://"),
    "clientId": text_field("clientId", 200, optional=True),
    "clientSecret": text_field("clientSecret", 500, optional=True),
    "isActive": bool_field("isActive"),
}


def _uuid4(value) -> bool:
    """@IsUUID('4'): the branch ids this database makes are version 7, and are refused."""
    from re import IGNORECASE, fullmatch
    return isinstance(value, str) and bool(fullmatch(
        r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}", value, IGNORECASE))


V4_BRANCH = dto.Field((_uuid4, "branchId must be a UUID"))

VINGS_FIELDS = {
    "branchId": V4_BRANCH,
    "mode": dto.Field(*dto.enum_of("mode", ("SIMULATION", "LIVE"))),
    "hospitalRohiniCode": text_field("hospitalRohiniCode", 60, optional=True),
    "vidalProviderId": text_field("vidalProviderId", 60, optional=True),
    "vingsBaseUrl": text_field("vingsBaseUrl", 300, optional=True),
    "apiKey": text_field("apiKey", 200, optional=True),
    "apiSecret": text_field("apiSecret", 500, optional=True),
    "isActive": bool_field("isActive"),
}
