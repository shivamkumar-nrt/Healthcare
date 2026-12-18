"""settings/appearance: the clinic's look, plus each user's font scale."""

import math

from app.common.guards.auth import User, is_uuid
from app.common.filters.errors import bad_request
from app.common.interceptors.response import iso_utc
from app.modules.settings.dto.appearance import TYPOGRAPHY_FIELDS
from app.modules.settings.entity.appearance import (CARD_COLOR_SOURCES, CATEGORIES, COLORS_MAX,
                                                      DENSITIES, FONT_FAMILIES, FONT_WEIGHTS, HEX,
                                                      STATUSES, TABLE, VISIT_NATURES)
from app.modules.settings.repository import appearance as repo
from app.modules.settings.repository import base as store


def _is_color(value) -> bool:
    return isinstance(value, str) and bool(HEX.fullmatch(value.strip()))


def pick_colors(stored) -> dict:
    """Only well-formed id -> colour pairs survive (pickDoctorColors)."""
    return {key.lower(): value.strip().lower() for key, value in (stored or {}).items()
            if is_uuid(key) and _is_color(value)}


def _defaults() -> dict:
    return {
        "typography": {"fontFamily": "system", "headingWeight": 500, "bodyWeight": 400,
                       "baseFontSize": 17.3, "radius": 10, "density": "comfortable"},
        "calendarColors": {
            "cardColorBy": "service",
            "category": dict.fromkeys(CATEGORIES),
            "status": dict.fromkeys(STATUSES),
            "visitNature": dict.fromkeys(VISIT_NATURES),
            "doctor": {},
            "room": {},
        },
    }


def resolve(row) -> dict:
    defaults = _defaults()
    typography, colors = row["typography"] or {}, row["calendarColors"] or {}
    base_colors = defaults["calendarColors"]
    statuses = colors.get("status") or {}
    return {
        "typography": {**defaults["typography"], **typography},
        "calendarColors": {
            "cardColorBy": colors.get("cardColorBy") or base_colors["cardColorBy"],
            "category": {**base_colors["category"], **(colors.get("category") or {})},
            # Retired statuses are dropped.
            "status": {key: statuses.get(key, None) for key in STATUSES},
            "visitNature": {**base_colors["visitNature"], **(colors.get("visitNature") or {})},
            "doctor": pick_colors(colors.get("doctor")),
            "room": pick_colors(colors.get("room")),
        },
    }


def response(row) -> dict:
    return {
        "id": str(row["id"]),
        "tenantId": str(row["tenantId"]),
        **resolve(row),
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def _row(conn, tenant_id: str):
    return store.get_or_create(conn, TABLE, tenant_id, typography={}, calendarColors={})


def _merge_typography(current: dict, incoming) -> dict:
    if incoming is None:
        return current
    incoming = incoming if isinstance(incoming, dict) else {}
    # An explicit null passes validation and is refused here.
    for key, known, refusal in (
            ("fontFamily", FONT_FAMILIES, "Unsupported font family."),
            ("density", DENSITIES, "Unsupported interface density."),
            ("headingWeight", FONT_WEIGHTS, "Unsupported font weight."),
            ("bodyWeight", FONT_WEIGHTS, "Unsupported font weight.")):
        if key in incoming and incoming[key] not in known:
            raise bad_request(refusal)
    return {key: current[key] if incoming.get(key) is None else incoming[key]
            for key in TYPOGRAPHY_FIELDS}


def _merge_map(current: dict, incoming, known: tuple, label: str) -> dict:
    if incoming is None:
        return current
    merged = dict(current)
    for key, value in incoming.items():
        if key not in known:
            raise bad_request(f"Unsupported {label}: {key}")
        if value is None or value == "":
            merged[key] = None
            continue
        if not _is_color(value):
            raise bad_request(f"Colour for {key} must be a hex value such as #4f46e5.")
        merged[key] = value.strip().lower()
    return merged


def _merge_colors(current: dict, incoming) -> dict:
    if incoming is None:
        return dict(current)
    if "cardColorBy" in incoming and incoming["cardColorBy"] not in CARD_COLOR_SOURCES:
        raise bad_request("Unsupported calendar card colour source.")
    return {
        "cardColorBy": incoming.get("cardColorBy") or current["cardColorBy"],
        "category": _merge_map(current["category"], incoming.get("category"), CATEGORIES,
                               "booking category"),
        "status": _merge_map(current["status"], incoming.get("status"), STATUSES,
                             "appointment status"),
        "visitNature": _merge_map(current["visitNature"], incoming.get("visitNature"),
                                  VISIT_NATURES, "visit nature"),
        "doctor": current["doctor"],
        "room": current["room"],
    }


def _merge_ids(conn, current: dict, incoming, table: str, tenant_id: str, one: str,
               unknown: str) -> dict:
    """Per-doctor or per-room colours; every id must belong to this clinic."""
    if incoming is None:
        return current
    merged, to_check = dict(current), []
    for raw, value in incoming.items():
        if not is_uuid(raw):
            raise bad_request(f"Unsupported {one}: {raw}")
        key = raw.lower()
        if value is None or value == "":
            merged.pop(key, None)
            continue
        if not _is_color(value):
            raise bad_request(f"The {one} colour must be a hex value such as #4f46e5.")
        merged[key] = value.strip().lower()
        to_check.append(key)
    if to_check:
        found = repo.count_in_clinic(conn, table, to_check, tenant_id)
        if found != len(set(to_check)):
            raise bad_request(f"A {one} colour was sent for {unknown}.")
    if len(merged) > COLORS_MAX:
        raise bad_request(f"At most {COLORS_MAX} of each can have their own colour.")
    return merged


def update(engine, tenant_id: str, dto: dict) -> dict:
    with engine.begin() as conn:  # the row is created even when the change is refused
        _row(conn, tenant_id)
    with engine.begin() as conn:
        row = _row(conn, tenant_id)
        current = resolve(row)
        typography = _merge_typography(current["typography"], dto.get("typography"))
        incoming = dto.get("calendarColors")
        incoming = None if incoming is None else incoming if isinstance(incoming, dict) else {}
        colors = _merge_colors(current["calendarColors"], incoming)
        for key, table, one, unknown in (
                ("doctor", "users", "doctor", "someone who is not a user of this clinic"),
                ("room", "procedure_rooms", "room", "a room that is not in this clinic")):
            colors[key] = _merge_ids(conn, current["calendarColors"][key],
                                     (incoming or {}).get(key), table, tenant_id, one, unknown)
        row = store.save_row(conn, TABLE, row,
                            {"typography": typography, "calendarColors": colors})
        return response(row)


def public_settings(engine, slug: str) -> dict:
    with engine.connect() as conn:
        tenant_id = store.tenant_id_by_slug(conn, slug)
        row = store.find_row(conn, TABLE, tenant_id) if tenant_id else None
    if not row:
        return _defaults()
    resolved = resolve(row)
    resolved["calendarColors"] = {**resolved["calendarColors"], "doctor": {}, "room": {}}
    return resolved


def _preference(user_id: str, scale: int, size) -> dict:
    effective = min(22, max(12, math.floor(size * scale / 100 * 10 + 0.5) / 10))
    effective = int(effective) if effective == int(effective) else effective
    return {"userId": user_id, "fontScale": scale, "baseFontSize": size,
            "effectiveFontSize": effective}


def get_preference(engine, user: User) -> dict:
    with engine.begin() as conn:
        scale = repo.font_scale(conn, user.id)
        size = resolve(_row(conn, user.tenant_id))["typography"]["baseFontSize"]
    return _preference(user.id, 100 if scale is None else scale, size)


def update_preference(engine, user: User, scale: int) -> dict:
    with engine.begin() as conn:
        existing = repo.preference_row(conn, user.id)
        if existing:
            store.save_row(conn, "user_appearance_preferences", existing,
                          {"fontScale": scale} if str(existing["tenantId"]) == user.tenant_id
                          else {"fontScale": scale, "tenantId": user.tenant_id})
        else:
            store.insert_row(conn, "user_appearance_preferences",
                            {"userId": user.id, "tenantId": user.tenant_id, "fontScale": scale})
        size = resolve(_row(conn, user.tenant_id))["typography"]["baseFontSize"]
    return _preference(user.id, scale, size)




def current_settings(engine, tenant_id: str) -> dict:
    with engine.begin() as conn:
        return response(_row(conn, tenant_id))
