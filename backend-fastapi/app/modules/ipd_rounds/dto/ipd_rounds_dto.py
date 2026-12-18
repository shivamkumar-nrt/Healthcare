"""Request validation schemas for IPD rounds."""

from app.core.dto import Field, boolean, one_of, string, uuid_value
from app.modules.ipd_rounds.entity.ipd_rounds_entity import NOTE_TYPES, SOAP, VISIT_TYPES


def _optional(key: str, maximum: int) -> Field:
    return Field(*string(key, maximum), optional=True)


SECTIONS = {k: _optional(k, 8000) for k in SOAP}
PRIVATE = Field(*boolean("isPrivate"), optional=True)
VISIT_FIELDS = {"visitType": Field(*one_of("visitType", VISIT_TYPES)),
                "remarks": _optional("remarks", 500)}
NOTE_FIELDS = {
    "noteType": Field(*one_of("noteType", NOTE_TYPES)), **SECTIONS,
    "visitId": Field(*uuid_value("visitId"), optional=True), "isPrivate": PRIVATE,
    "aiDraftId": Field(*uuid_value("aiDraftId"), optional=True),
}
UPDATE_FIELDS = {**SECTIONS, "isPrivate": PRIVATE}
ADDENDUM_FIELDS = {"text": Field(*string("text", 4000, 3))}
