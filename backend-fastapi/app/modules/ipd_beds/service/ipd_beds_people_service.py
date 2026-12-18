"""Staff names and the doctor-role rule used across IPD."""

from sqlalchemy.engine import Connection

from app.modules.ipd_beds.repository import ipd_beds_repository as repository
from app.modules.ipd_beds.entity.ipd_beds_entity import CLINICIAN_ROLES


def is_doctor_role(name: str | None) -> bool:
    name = (name or "").strip().lower()
    return "doctor" in name or name in CLINICIAN_ROLES


def find_user(conn: Connection, tenant_id: str, user_id) -> dict | None:
    """A live user of this clinic with their role name."""
    if user_id is None:
        return None
    return repository.find_user(conn, tenant_id, str(user_id))


def profile(conn: Connection, user_id) -> dict | None:
    return repository.profile_of(conn, str(user_id))


def full_name(row: dict | None) -> str:
    return f"{row['firstName'] or ''} {row['lastName'] or ''}".strip() if row else ""


def names(conn: Connection, ids, fallback: str = "Staff") -> dict:
    """userId -> "First Last", `fallback` for anyone without a profile."""
    unique = list({str(i) for i in ids if i})
    if not unique:
        return {}
    found = {r["userId"]: full_name(r) or fallback
             for r in repository.profile_names(conn, unique)}
    return {i: found.get(i, fallback) for i in unique}
