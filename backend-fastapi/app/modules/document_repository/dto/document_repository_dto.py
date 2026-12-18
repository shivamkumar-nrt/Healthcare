"""Request validation schemas for the document repository."""

from app.core.dto import Field, one_of, string, uuid_value
from app.modules.document_repository.entity.document_repository_entity import CHANNELS, CONTEXTS, LANGUAGES, STATUSES


def _rules(key: str, maximum: int | None) -> tuple:
    """@MaxLength (if any) then @IsString, in the order class-validator runs them."""
    if maximum:
        return string(key, maximum)
    return ((lambda v: isinstance(v, str), f"{key} must be a string"),)


def _filled(key: str, maximum: int | None = None) -> Field:
    """@IsString, @IsNotEmpty, @MaxLength."""
    rules = _rules(key, maximum)
    empty = (lambda v: v is not None and v != "", f"{key} should not be empty")
    return Field(*rules[:-1], empty, rules[-1])


def _text(key: str, maximum: int | None = None) -> Field:
    return Field(*_rules(key, maximum), optional=True)


def _enum(key: str, values: tuple, optional: bool = True) -> Field:
    return Field(*one_of(key, values), optional=optional)


def _each(value, kind) -> bool:
    return all(isinstance(v, kind) for v in (value if isinstance(value, list) else [value]))


def _list(key: str, kind, noun: str) -> Field:
    return Field((lambda v: _each(v, kind), f"each value in {key} must be {noun}"),
                 (lambda v: isinstance(v, list), f"{key} must be an array"), optional=True)


_LISTS = {"tags": _list("tags", str, "a string"),
          "placeholders": _list("placeholders", str, "a string")}
CREATE_FIELDS = {
    "title": _filled("title", 255),
    "folderKey": _filled("folderKey", 80),
    "subfolderKey": _filled("subfolderKey", 120),
    "language": _enum("language", LANGUAGES),
    "version": _text("version", 24),
    **_LISTS,
    "content": _filled("content"),
}
UPDATE_FIELDS = {
    "title": _text("title", 255),
    "folderKey": _text("folderKey", 80),
    "subfolderKey": _text("subfolderKey", 120),
    "language": _enum("language", LANGUAGES),
    "version": _text("version", 24),
    "approvalStatus": _enum("approvalStatus", STATUSES),
    **_LISTS,
    "content": _text("content"),
}
PERSONALIZE_FIELDS = {
    "patientId": Field(*uuid_value("patientId")),
    "appointmentId": Field(*uuid_value("appointmentId"), optional=True),
    "title": _text("title", 255),
    "attachmentContext": _enum("attachmentContext", CONTEXTS),
    "fieldValues": Field((lambda v: isinstance(v, dict), "fieldValues must be an object"),
                         optional=True),
}
COPY_SHARE_FIELDS = {
    "channel": _enum("channel", CHANNELS, optional=False),
    "recipient": _filled("recipient", 255),
    "signatureLogs": _list("signatureLogs", dict, "an object"),
}
# A DTO's own fields report before the inherited ones.
SHARE_FIELDS = {**COPY_SHARE_FIELDS, **PERSONALIZE_FIELDS}
SEARCH_FIELDS = {"query": _text("query"), "language": _enum("language", LANGUAGES),
                 "folderKey": _text("folderKey")}
