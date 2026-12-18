"""Who is a doctor, and the doctor-meta shape every picker uses."""

import re

from sqlalchemy.engine import Connection

from app.common.guards.auth import User, is_uuid
from app.core.branches import resolve_scope
from app.core.service_catalogue import plain_number
from app.modules.appointments.repository import appointments_doctors_repository as repo
from app.modules.appointments.entity.appointments_entity import CALENDAR_COLOR, DOCTOR_ROLE_SQL

_HEX = re.compile(CALENDAR_COLOR)


def doctor_meta(row) -> dict:
    """AppointmentsMapper.toDoctorMeta."""
    name = " ".join(filter(None, ((row["firstName"] or "").strip(),
                                  (row["lastName"] or "").strip())))
    experience = re.match(r"\s*([+-]?\d+)", row["experience"] or "0")
    return {
        "id": str(row["id"]),
        "fullName": name or "Unknown Doctor",
        "specialization": row["specialization"],
        "departmentId": str(row["departmentId"]) if row["departmentId"] else None,
        "departmentName": row["departmentName"],
        "branchId": str(row["branchId"]) if row["branchId"] else None,
        "branchName": row["branchName"],
        "fee": plain_number(float(row["consultationFee"] or 0)),
        "experience": int(experience[1]) if experience else 0,
        "languages": [row["language"]] if row["language"] else [],
        "videoConsult": bool(row["workingHours"]),
    }


def bookable_staff(conn: Connection, user: User, condition: str,
                   branch_id: str | None = None) -> list[dict]:
    """Active tenant staff matching `condition` (trusted SQL), within the caller's branches."""
    scope = resolve_scope(conn, user)
    where = ['u."tenantId" = :tenant', "u.\"userType\" = 'TENANT'", 'u."isActive" = true',
             'u."deletedAt" IS NULL', condition]
    params = {"tenant": user.tenant_id}
    at_branch = ('(p."branchId" = ANY(CAST(:{0} AS uuid[])) OR EXISTS (SELECT 1'
                 ' FROM user_branch_assignments a WHERE a."userId" = u.id'
                 ' AND a."deletedAt" IS NULL AND a."branchId" = ANY(CAST(:{0} AS uuid[]))))')
    # No branch assignment at all means no restriction, not an empty list.
    if not scope.tenant_wide and scope.branch_ids:
        where.append(at_branch.format("scope"))
        params["scope"] = scope.branch_ids
    if branch_id:
        where.append(at_branch.format("branch"))
        params["branch"] = [branch_id]
    rows = repo.bookable_staff_rows(conn, where, params)
    return [doctor_meta(row) for row in rows]


def _calendar_colors(conn: Connection, tenant_id: str) -> dict:
    stored = repo.calendar_colors(conn, tenant_id)
    doctors = stored.get("doctor") if isinstance(stored, dict) else None
    return {
        key.lower(): value.strip().lower()
        for key, value in (doctors if isinstance(doctors, dict) else {}).items()
        if is_uuid(key) and isinstance(value, str) and _HEX.fullmatch(value.strip())
    }


def list_doctors(conn: Connection, user: User) -> list[dict]:
    """TenantAppointmentsService.listDoctors."""
    colors = _calendar_colors(conn, user.tenant_id)
    return [{**doctor, "calendarColor": colors.get(doctor["id"].lower())}
            for doctor in bookable_staff(conn, user, DOCTOR_ROLE_SQL)]
