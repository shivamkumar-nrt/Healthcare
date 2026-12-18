"""Request validation schema for pharmacy appearance."""

import re

from app.core.dto import Field, is_number
from app.modules.pharmacy_appearance.entity.pharmacy_appearance_entity import COLOURS as COLOUR_KEYS
from app.modules.pharmacy_appearance.entity.pharmacy_appearance_entity import DENSITIES, FONTS, WEIGHTS

_HEX = re.compile(r"#[0-9a-fA-F]{6}")


def _colour() -> Field:
    return Field((lambda v: isinstance(v, str) and bool(_HEX.fullmatch(v)),
                  "Use a colour like #1d63ed."), optional=True)


def _pick(key: str, values: tuple) -> Field:
    return Field((lambda v: not isinstance(v, bool) and v in values,
                  f"{key} must be one of the following values:"
                  f" {', '.join(str(v) for v in values)}"), optional=True)


def _range(key: str, low: int, high: int) -> Field:
    return Field(
        (lambda v: is_number(v) and v <= high, f"{key} must not be greater than {high}"),
        (lambda v: is_number(v) and v >= low, f"{key} must not be less than {low}"),
        (is_number, f"{key} must be a number conforming to the specified constraints"),
        optional=True)


def _nested(key: str, items: dict) -> Field:
    return Field((lambda v: isinstance(v, (dict, list)),
                  f"nested property {key} must be either object or array"),
                 optional=True, items=items)


COLOURS = {key: _colour() for key in COLOUR_KEYS}
TYPOGRAPHY = {
    "fontFamily": _pick("fontFamily", FONTS),
    "baseFontSize": _range("baseFontSize", 13, 20),
    "headingWeight": _pick("headingWeight", WEIGHTS),
    "bodyWeight": _pick("bodyWeight", WEIGHTS),
    "radius": _range("radius", 0, 20),
    "density": _pick("density", DENSITIES)}
BODY = {"colors": _nested("colors", COLOURS), "typography": _nested("typography", TYPOGRAPHY)}
