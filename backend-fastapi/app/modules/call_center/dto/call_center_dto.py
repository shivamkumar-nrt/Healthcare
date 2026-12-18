"""Call center request validation schemas."""

from app.core import dto, iso_dates
from app.modules.call_center.entity.call_center_entity import DIRECTIONS, STATUSES


def _optional(*rules) -> dto.Field:
    return dto.Field(*rules, optional=True)


CALL = {
    "direction": dto.Field(*dto.one_of("direction", DIRECTIONS)),
    "contactName": dto.Field(*dto.string("contactName", 160)),
    "contactPhone": dto.Field(*dto.string("contactPhone", 40)),
    "patientId": _optional((lambda v: isinstance(v, str), "patientId must be a string")),
    "patientNumber": _optional(*dto.string("patientNumber", 160)),
    "status": _optional(*dto.one_of("status", STATUSES)),
    "startedAt": _optional(*iso_dates.rule("startedAt")),
    "endedAt": _optional(*iso_dates.rule("endedAt")),
    "durationSeconds": _optional(*dto.integer("durationSeconds", 0, 86400)),
    "outcome": _optional(*dto.string("outcome", 80)),
    "notes": _optional(*dto.string("notes", 2000)),
    "recordingUrl": _optional(*dto.string("recordingUrl", 500)),
    "transcript": _optional((lambda v: isinstance(v, list), "transcript must be an array")),
    "metadata": _optional((lambda v: isinstance(v, dict), "metadata must be an object")),
}
NOTES = {
    "notes": dto.Field(*dto.string("notes", 2000)),
    "outcome": _optional(*dto.string("outcome", 80)),
}
