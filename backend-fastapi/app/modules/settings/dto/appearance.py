"""Request validation schemas for settings/appearance."""

import math

from app.core.dto import Field, integer, number
from app.modules.settings.entity.appearance import (CARD_COLOR_SOURCES, DENSITIES, FONT_FAMILIES,
                                                      FONT_WEIGHTS)


def _one_of(key: str, values: tuple) -> Field:
    listed = ", ".join(str(v) for v in values)
    return Field((lambda v: not isinstance(v, bool) and v in values,
                  f"{key} must be one of the following values: {listed}"), optional=True)


def _map(key: str) -> Field:
    return Field((lambda v: isinstance(v, dict), f"{key} must be an object"), optional=True)


TYPOGRAPHY_FIELDS = {
    "fontFamily": _one_of("fontFamily", FONT_FAMILIES),
    "headingWeight": _one_of("headingWeight", FONT_WEIGHTS),
    "bodyWeight": _one_of("bodyWeight", FONT_WEIGHTS),
    "baseFontSize": Field(*number("baseFontSize", 13, 20), optional=True),
    "radius": Field(*integer("radius", 0, 20), optional=True),
    "density": _one_of("density", DENSITIES),
}
COLOR_FIELDS = {
    "cardColorBy": _one_of("cardColorBy", CARD_COLOR_SOURCES),
    "category": _map("category"),
    "status": _map("status"),
    "visitNature": _map("visitNature"),
    "doctor": _map("doctor"),
    "room": _map("room"),
}


def _nested(key: str, items: dict) -> Field:
    return Field((lambda v: isinstance(v, (dict, list)),
                  f"nested property {key} must be either object or array"),
                 optional=True, items=items)


FIELDS = {"typography": _nested("typography", TYPOGRAPHY_FIELDS),
          "calendarColors": _nested("calendarColors", COLOR_FIELDS)}
PREFERENCE_FIELDS = {"fontScale": Field(*integer("fontScale", 85, 130))}


def whole(body):
    """JSON has one number type: 14.0 is the integer 14."""
    if isinstance(body, dict):
        return {k: whole(v) for k, v in body.items()}
    if isinstance(body, list):
        return [whole(v) for v in body]
    if isinstance(body, float) and math.isfinite(body) and body.is_integer():
        return int(body)
    return body
