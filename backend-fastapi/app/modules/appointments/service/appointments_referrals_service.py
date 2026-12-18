"""Referrals: the reads."""

import math

from app.common.guards.auth import User, is_uuid
from app.core.branches import branch_filter_ids, resolve_scope
from app.common.filters.errors import not_found
from app.modules.appointments.repository import appointments_repository as db
from app.modules.appointments.repository import appointments_referrals_repository as repo
from app.modules.appointments.entity.appointments_entity import age

_SORTS = ("referralDate", "createdAt", "updatedAt", "status", "urgency")
_SOURCE = ('appointment_referrals r LEFT JOIN patients p ON p.id = r."patientId"'
           ' AND p."deletedAt" IS NULL')


def _display(user) -> str:
    profile = (user or {}).get("profile") or {}
    name = " ".join(filter(None, ((profile.get(k) or "").strip()
                                  for k in ("firstName", "lastName"))))
    return name or "Doctor"


def responses(conn, found: list[dict]) -> list[dict]:
    column = lambda key: [r[key] for r in found]
    patients = db.keyed(conn, "patients", column("patientId"))
    doctors = db.users(conn, column("sourceDoctorId") + column("targetDoctorId"))
    departments = db.keyed(conn, "departments",
                           column("sourceDepartmentId") + column("targetDepartmentId"))
    branches = db.keyed(conn, "branches", column("sourceBranchId"))
    first = lambda *values: next((v for v in values if v is not None), None)
    result = []
    for r in found:
        patient = patients.get(r["patientId"]) or {}
        target = doctors.get(r["targetDoctorId"])
        result.append({
            **{k: r[k] for k in ("id", "referralNumber", "patientId", "sourceAppointmentId",
                                 "sourceDoctorId", "sourceDepartmentId", "sourceBranchId",
                                 "targetDoctorId", "targetDepartmentId")},
            "patientName": first(patient.get("fullName"), "Patient"),
            "patientAge": age(patient.get("dateOfBirth")),
            "patientGender": patient.get("gender"),
            "referralType": r["referralType"],
            "referredBy": _display(doctors.get(r["sourceDoctorId"])),
            "referredByDept": first((departments.get(r["sourceDepartmentId"]) or {}).get("name"),
                                    "Department"),
            "referredTo": _display(target) if target
            else first(r["targetDoctorName"], "External Specialist"),
            "referredToDept": first((departments.get(r["targetDepartmentId"]) or {}).get("name"),
                                    r["targetDepartmentName"], "External"),
            "referredToHospital": r["targetHospitalName"],
            "targetDoctorEmail": r["targetDoctorEmail"],
            "targetDoctorPhone": r["targetDoctorPhone"],
            "reason": r["reason"], "diagnosis": r["diagnosis"], "urgency": r["urgency"],
            "status": r["status"], "referralDate": r["referralDate"],
            "appointmentDate": r["targetAppointmentDate"], "completedDate": r["completedDate"],
            "notes": r["notes"], "feedbackNotes": r["feedbackNotes"],
            "branch": first((branches.get(r["sourceBranchId"]) or {}).get("name"), "Branch"),
        })
    return result


def list_referrals(conn, user: User, active_branch: str | None, dto: dict) -> dict:
    page = max(1, int(dto.get("page") or 1))
    limit = min(max(int(10 if dto.get("limit") is None else dto["limit"]), 1), 100)
    sort_by = dto.get("sortBy") if dto.get("sortBy") in _SORTS else "referralDate"
    order = "ASC" if dto.get("sortOrder") == "ASC" else "DESC"
    params: dict = {"tenant": user.tenant_id}
    where = ['r."tenantId" = :tenant', 'r."deletedAt" IS NULL']
    branches = branch_filter_ids(conn, user, active_branch)
    if branches is not None:
        if branches:
            params["branches"] = branches
            where.append('r."sourceBranchId" IN :branches')
        else:
            where.append("1 = 0")
    for key, condition in (("appointmentDate", 'r."referralDate" = :appointmentDate'),
                           ("dateFrom", 'r."referralDate" >= :dateFrom'),
                           ("dateTo", 'r."referralDate" <= :dateTo'),
                           ("status", "r.status::text = :status"),
                           ("referralType", 'r."referralType"::text = :referralType'),
                           ("urgency", "r.urgency::text = :urgency"),
                           ("patientId", 'r."patientId" = :patientId'),
                           ("sourceDoctorId", 'r."sourceDoctorId" = :sourceDoctorId'),
                           ("targetDoctorId", 'r."targetDoctorId" = :targetDoctorId')):
        if dto.get(key):
            params[key] = dto[key]
            where.append(condition)
    search = (dto.get("search") or "").strip().lower()
    if search:
        params["search"] = f"%{search}%"
        columns = ('r."referralNumber"', 'p."fullName"', 'p."patientNumber"',
                   "COALESCE(r.\"targetDoctorName\", '')",
                   "COALESCE(r.\"targetDepartmentName\", '')",
                   "COALESCE(r.\"targetHospitalName\", '')", "COALESCE(r.reason, '')",
                   "COALESCE(r.diagnosis, '')")
        where.append("(" + " OR ".join(f"LOWER({c}) LIKE :search" for c in columns) + ")")
    clause = f" FROM {_SOURCE} WHERE " + " AND ".join(where)
    summary = repo.summary(conn, clause, params)
    total = summary.pop("total")
    # TypeORM keeps one entry per column, so the two fallbacks replace an equal sort.
    sorting = {sort_by: order, "referralDate": "DESC", "createdAt": "DESC"}
    ordered = ", ".join(f'r."{c}" {d}' for c, d in sorting.items())
    found = repo.page(conn, clause, ordered, params, limit, (page - 1) * limit)
    return {
        "summary": summary,
        "items": responses(conn, found),
        "pagination": {"page": page, "limit": limit, "totalItems": total,
                       "totalPages": math.ceil(total / limit), "sortBy": sort_by,
                       "sortOrder": order},
    }


def find(conn, user: User, referral_id: str) -> dict:
    row = is_uuid(referral_id) and repo.by_id_for_tenant(conn, referral_id, user.tenant_id)
    if row and row["sourceBranchId"]:
        scope = resolve_scope(conn, user)
        if not scope.tenant_wide and row["sourceBranchId"] not in scope.branch_ids:
            row = None
    if not row:
        raise not_found("Referral not found")
    return row


def get(conn, user: User, referral_id: str) -> dict:
    return responses(conn, [find(conn, user, referral_id)])[0]


def for_appointment(conn, user: User, appointment_id: str) -> list[dict]:
    exists = repo.live_appointment_id(conn, appointment_id, user.tenant_id)
    if not exists:
        raise not_found("Appointment not found")
    return responses(conn, repo.for_source_appointment(conn, user.tenant_id, appointment_id))
