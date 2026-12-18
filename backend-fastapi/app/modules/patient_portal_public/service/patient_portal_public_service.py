"""The public doctor pages and the website's contact form."""

import logging

from sqlalchemy.engine import Connection, Engine

from app.common.guards.auth import is_uuid
from app.common.filters.errors import ApiError, not_found
from app.core.public_branch import to_public_branch
from app.modules.patient_portal_public.repository import patient_portal_public_repository as repo
from app.modules.patient_portal_public.entity.patient_portal_public_entity import DAYS as _DAYS
from app.modules.patient_portal_public.service.patient_portal_public_browse_service import (bookable_tenant, number,
                                                              public_tenant)
from app.modules.settings.service import telecrm

logger = logging.getLogger("klinivate")


def initials(value: str) -> str:
    return "".join(part[:1] for part in value.split(" "))[:2].upper()


def _list_item(row) -> dict:
    name = " ".join(filter(None, (row["firstName"], row["lastName"]))).strip() or row["email"]
    department = row["department"] if row["department"] is not None else row["role"]
    return {
        "id": row["id"], "name": name, "avatar": initials(name),
        "specialization": row["specialization"], "department": department,
        "designation": row["designation"], "qualification": row["qualification"],
        "experience": row["experience"], "consultationFee": number(row["consultationFee"]),
        "branch": row["branch"], "workingDays": row["workingDays"],
        "workingHours": row["workingHours"],
    }


def doctors(conn: Connection, slug: str) -> list[dict]:
    tenant = public_tenant(conn, slug)
    rows = repo.doctors(conn, tenant["id"])
    return [_list_item(row) for row in rows]


def branches(conn: Connection, slug: str) -> list[dict]:
    """getPublicBranches: active clinic and branch sites that have no host branch."""
    tenant = public_tenant(conn, slug)
    rows = repo.public_branches(conn, tenant["id"])
    return [to_public_branch(row) for row in rows]


def doctor(conn: Connection, slug: str, doctor_id: str) -> dict:
    tenant = public_tenant(conn, slug)
    if not is_uuid(doctor_id):
        raise ApiError(500, "Internal server error")  # NestJS lets the database refuse it
    row = repo.doctor(conn, tenant["id"], doctor_id)
    if not row:
        raise not_found(f"Doctor {doctor_id} not found")
    sessions = repo.doctor_sessions(conn, tenant["id"], doctor_id)
    ordered = sorted((dict(s) for s in sessions), key=lambda s: (
        _DAYS.index(s["day"]) if s["day"] in _DAYS else len(_DAYS), s["startTime"]))
    return {**_list_item(row), "licenseNo": row["licenseNo"], "bio": row["bio"],
            "scheduleSessions": ordered}


def contact_enquiry(engine: Engine, slug: str, dto: dict) -> dict:
    values = {key: dto[key].strip() for key in ("name", "email", "subject", "message")}
    values["phone"] = (dto.get("phone") or "").strip() or None
    with engine.begin() as conn:
        tenant = public_tenant(conn, slug)
        enquiry_id = repo.insert_enquiry(conn, tenant["id"], values)
    try:
        sync = telecrm.push_website_enquiry(engine, tenant["id"], enquiry_id, dto)
    except Exception as error:
        logger.warning("Website enquiry TeleCRM sync failed: %s", type(error).__name__)
        sync = {"status": "failed_request", "error": "TeleCRM request failed.", "queuedAt": None}
    with engine.begin() as conn:
        repo.record_sync(conn, enquiry_id, sync)
    return {"id": enquiry_id, "submitted": True, "telecrmSyncStatus": sync["status"]}


def read(engine: Engine, build):
    """Runs `build(conn)` on a read connection."""
    with engine.connect() as conn:
        return build(conn)


def for_clinic(engine: Engine, slug: str, build):
    """resolvePublicBookingTenant, then the list for that clinic."""
    def run(conn):
        tenant = public_tenant(conn, slug)
        bookable_tenant(conn, tenant["id"])
        return build(conn, tenant["id"])

    return read(engine, run)
