"""Port of blood-bank-lookups.service.ts: small read-only lists for dropdowns, cut
down to the few fields a picker needs (no contact details, no configuration)."""

from sqlalchemy.engine import Engine

from app.core.blood_bank import core
from app.modules.blood_bank_lookups.repository import blood_bank_lookups_repository as repo


def _pick(row: dict, *keys: str) -> dict:
    return {key: row[key] for key in keys}


def banks(engine: Engine, tenant_id: str) -> list:
    with engine.connect() as conn:
        found = repo.active_banks(conn, tenant_id)
    return [_pick(r, "id", "code", "name") for r in found]


def _shelf_life(master: dict):
    hours = (master["config"] or {}).get("shelfLifeHours")
    usable = master["type"] == "COMPONENT" and isinstance(hours, (int, float)) \
        and not isinstance(hours, bool) and hours > 0
    return hours if usable else None


def masters(engine: Engine, tenant_id: str, master_type: str) -> list:
    with engine.connect() as conn:
        found = repo.active_masters(conn, tenant_id, master_type)
    return [{**_pick(r, "code", "name", "sortOrder"), "shelfLifeHours": _shelf_life(r)}
            for r in found]


def donors(engine: Engine, tenant_id: str, search: str | None) -> list:
    with engine.connect() as conn:
        return repo.active_donors(conn, tenant_id, search)


def storage_locations(engine: Engine, tenant_id: str, bank_id: str) -> list:
    with engine.connect() as conn:
        found = repo.active_storage_locations(conn, tenant_id, bank_id)
    return [_pick(r, "id", "code", "name", "level", "parentId") for r in found]


def staff(engine: Engine, tenant_id: str, search: str | None) -> list:
    with engine.connect() as conn:
        found = repo.active_staff(conn, tenant_id, search)
    return [{"id": r["id"], "name": " ".join(
        n for n in (r["firstName"], r["lastName"]) if n).strip() or "Staff member"}
        for r in found]


def workflow_settings(engine: Engine, tenant_id: str) -> dict:
    with engine.connect() as conn:
        settings = core.get_settings(conn, tenant_id)
    return {
        **_pick(settings, "requiredScreeningTestTypes", "requiredUnitTestTypes",
                "nearExpiryHours", "assessmentValidityHours", "reservationExpiryHours"),
        "compatibilityEnforced": settings["compatibilityMatrix"] is not None,
    }
