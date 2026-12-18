"""Query validation for the public directory (the NestJS query DTOs)."""

import math
import re

from app.core.dto import Field, boolean, check, integer, one_of, string
from app.core.public_branch import js_trim
from app.modules.public_directory.service import public_directory_mapper_service as mapper
from app.modules.public_directory.entity.public_directory_entity import (
    DOCTOR_SORTS, GENDERS, HOSPITAL_SORTS, MAX_FEE, MAX_LIMIT,
)

BOOLEANS = {"true": True, "1": True, "false": False, "0": False}
SLUG = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")


def _text(key: str) -> Field:
    return Field(*string(key, 80), optional=True)


# The own fields of a query class report before the shared ones.
_SHARED = {
    "search": _text("search"), "specialty": _text("specialty"), "city": _text("city"),
    "page": Field(*integer("page", 1, 10_000), optional=True),
    "limit": Field(*integer("limit", 1, MAX_LIMIT), optional=True),
}
HOSPITALS = {"sortBy": Field(*one_of("sortBy", HOSPITAL_SORTS), optional=True), **_SHARED}
DOCTORS = {
    "hospital": Field(
        (lambda v: isinstance(v, str) and re.fullmatch(r"[a-z0-9-]+", v, re.I) is not None,
         "hospital must match /^[a-z0-9-]+$/i regular expression"),
        *string("hospital", 63), optional=True),
    "teleconsultation": Field(*boolean("teleconsultation"), optional=True),
    "acceptingNewPatients": Field(*boolean("acceptingNewPatients"), optional=True),
    "gender": Field(*one_of("gender", GENDERS), optional=True),
    "language": Field(*string("language", 40), optional=True),
    "minFee": Field(*integer("minFee", 0, MAX_FEE), optional=True),
    "maxFee": Field(*integer("maxFee", 0, MAX_FEE), optional=True),
    "sortBy": Field(*one_of("sortBy", DOCTOR_SORTS), optional=True), **_SHARED,
}


def _trim_or_undefined(value):
    """The DTO's @Transform: blank text is dropped, other values pass through."""
    if not isinstance(value, str):
        return value
    return js_trim(value) or None


def validate_query(raw: dict, fields: dict) -> dict:
    """@Type(() => Number) on page and limit, trimOrUndefined on the text filters."""
    query = {}
    for key, value in raw.items():
        if key in ("page", "limit", "minFee", "maxFee"):
            query[key] = mapper.whole(mapper.js_number(value)) if not isinstance(value, list) else math.nan
        elif key in ("teleconsultation", "acceptingNewPatients"):
            query[key] = BOOLEANS.get(value, value) if isinstance(value, str) else value
        elif key in ("search", "specialty", "city", "hospital", "gender", "language"):
            query[key] = _trim_or_undefined(value)
        else:
            query[key] = value
    return check(query, fields)
