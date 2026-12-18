"""Live chat request validation schemas."""

import re

from app.core.dto import Field, boolean, string

# @IsUUID() of validator 13 is strict about the version and variant digits.
_UUID = re.compile(
    r"([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
    r"|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)", re.IGNORECASE)


def _is_uuid(value) -> bool:
    return isinstance(value, str) and bool(_UUID.fullmatch(value))


def _uuid_field(key: str) -> Field:
    return Field((_is_uuid, f"{key} must be a UUID"))


def _member_ids(minimum: int, optional: bool = False) -> Field:
    def all_uuids(value):
        return all(_is_uuid(v) for v in (value if isinstance(value, list) else [value]))

    rules = [(all_uuids, "each value in memberUserIds must be a UUID"),
             (lambda v: isinstance(v, list) and len(v) <= 200,
              "memberUserIds must contain no more than 200 elements")]
    if minimum:
        rules.append((lambda v: isinstance(v, list) and len(v) >= minimum,
                      "memberUserIds must contain at least 1 elements"))
    rules.append((lambda v: isinstance(v, list), "memberUserIds must be an array"))
    return Field(*rules, optional=optional)


ATTACHMENT_FIELDS = {
    "type": Field((lambda v: v == "image", "type must be one of the following values: image")),
    "name": Field(*string("name", 255)),
    "size": Field(*string("size", 40)),
    "dataUrl": Field((lambda v: isinstance(v, str), "dataUrl must be a string")),
}
MESSAGE_FIELDS = {
    "body": Field(*string("body", 4000)),
    "attachment": Field(
        (lambda v: isinstance(v, (dict, list)),
         "nested property attachment must be either object or array"),
        optional=True, items=ATTACHMENT_FIELDS),
}
STAFF_FIELDS = {"userId": _uuid_field("userId")}
PATIENT_FIELDS = {"patientId": _uuid_field("patientId")}
TYPING_FIELDS = {"isTyping": Field(*boolean("isTyping"))}
GROUP_FIELDS = {"name": Field(*string("name", 80)), "memberUserIds": _member_ids(1)}
GROUP_UPDATE_FIELDS = {
    "name": Field(*string("name", 80), optional=True),
    "memberUserIds": _member_ids(0, optional=True),
}
