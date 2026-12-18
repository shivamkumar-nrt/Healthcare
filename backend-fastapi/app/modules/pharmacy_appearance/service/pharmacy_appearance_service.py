"""PharmacyAppearanceService and pharmacy.appearance.ts."""

import re

from fastapi import Request

from app.common.guards.auth import User
from app.core.pharmacy_common import journal
from app.modules.pharmacy_appearance.repository import pharmacy_appearance_repository as repo
from app.modules.pharmacy_appearance.entity.pharmacy_appearance_entity import COLOURS, DENSITIES, FONTS, WEIGHTS

_HEX = re.compile(r"#[0-9a-f]{6}", re.IGNORECASE)


def _colour(value):
    if isinstance(value, str) and _HEX.fullmatch(value.strip()):
        return value.strip().lower()
    return None


def _number(value, low: int, high: int):
    try:
        number = float(value) if value not in (None, "") else None
    except (TypeError, ValueError):
        return None
    if number is None or number != number or number in (float("inf"), float("-inf")):
        return None
    found = int(min(max(number, low), high) * 10 + 0.5) / 10
    return int(found) if found.is_integer() else found


def _choice(value, choices: tuple):
    if isinstance(value, bool) or value not in choices:
        return None
    return choices[choices.index(value)]


def normalise(stored) -> dict:
    stored = stored if isinstance(stored, dict) else {}
    colours, type_ = stored.get("colors") or {}, stored.get("typography") or {}
    return {
        "colors": {key: _colour(colours.get(key)) for key in COLOURS},
        "typography": {
            "fontFamily": _choice(type_.get("fontFamily"), FONTS),
            "baseFontSize": _number(type_.get("baseFontSize"), 13, 20),
            "headingWeight": _choice(type_.get("headingWeight"), WEIGHTS),
            "bodyWeight": _choice(type_.get("bodyWeight"), WEIGHTS),
            "radius": _number(type_.get("radius"), 0, 20),
            "density": _choice(type_.get("density"), DENSITIES)}}


def for_slug(conn, slug: str | None) -> dict:
    tenant = slug and repo.find_tenant_by_slug(conn, slug)
    row = repo.find_settings(conn, tenant["id"]) if tenant else None
    return normalise(row["settings"] if row else None)


def save(conn, request: Request, user: User, dto: dict) -> dict:
    row = repo.find_settings(conn, user.tenant_id)
    before = normalise(row["settings"] if row else None)
    # A sent group replaces the whole stored group: NestJS spreads the DTO instance, whose
    # unsent fields are own `undefined` properties.
    after = normalise({key: before[key] if dto.get(key) is None else dto[key]
                       for key in ("colors", "typography")})
    if row:
        row = repo.update_settings(conn, row, after)
    else:
        row = repo.insert_settings(conn, user.tenant_id, after)
    journal(conn, request, user, "UPDATE", "pharmacy_appearance_settings", row["id"],
            {"appearance": before}, {"appearance": after})
    return after
