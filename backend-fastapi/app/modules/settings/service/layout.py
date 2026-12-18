"""settings/consultation-layout."""

import math

from app.common.filters.errors import bad_request
from app.common.interceptors.response import iso_utc
from app.modules.settings.entity.layout import PRINT_TEMPLATES, SECTIONS, TABLE
from app.modules.settings.repository import base as store


def _number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _assert_known(sections: dict) -> None:
    for section, state in sections.items():
        if section not in SECTIONS:
            raise bad_request("Unsupported consultation section.")
        state = state if isinstance(state, dict) else {}
        flags = [state.get("enabled"), state.get("defaultOpen")]
        if "showInPrint" in state:
            flags.append(state["showInPrint"])
        if not all(isinstance(flag, bool) for flag in flags):
            raise bad_request("Invalid consultation section state.")
        if "order" in state and not _number(state["order"]):
            raise bad_request("Invalid consultation section order.")


def merge(sections: dict) -> dict:
    """Every known section, filled from the defaults and renumbered 0..n."""
    def state(section):
        value = sections.get(section)
        return value if isinstance(value, dict) else {}

    def position(section):
        order = state(section).get("order")
        default = SECTIONS.index(section)
        return (default if order is None else order, default)

    ordered = sorted(SECTIONS, key=position)

    def flag(section, key):
        value = state(section).get(key)
        return True if value is None else value

    return {
        section: {"enabled": flag(section, "enabled"), "defaultOpen": flag(section, "defaultOpen"),
                  "showInPrint": flag(section, "showInPrint"), "order": ordered.index(section)}
        for section in SECTIONS
    }


def response(row) -> dict:
    template = row["printTemplate"]
    return {
        "id": str(row["id"]),
        "tenantId": str(row["tenantId"]),
        "sections": merge(row["sections"] or {}),
        "printTemplate": template if template in PRINT_TEMPLATES else "classic",
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def _row(conn, tenant_id: str):
    return store.get_or_create(conn, TABLE, tenant_id, sections=merge({}))


def get_settings(engine, tenant_id: str) -> dict:
    with engine.begin() as conn:
        return response(_row(conn, tenant_id))


def update(engine, tenant_id: str, dto: dict) -> dict:
    _assert_known(dto["sections"])
    with engine.begin() as conn:
        row = _row(conn, tenant_id)
        changes = {"sections": merge(dto["sections"])}
        if "printTemplate" in dto:
            changes["printTemplate"] = dto["printTemplate"]
        return response(store.save_row(conn, TABLE, row, changes))
