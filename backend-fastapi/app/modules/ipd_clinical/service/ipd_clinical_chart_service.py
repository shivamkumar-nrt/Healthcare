"""The admission, bed, ward and patient a chart row is shown with, and the clinic's clock."""

from datetime import UTC, datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.common.filters.errors import ApiError
from app.modules.ipd_beds.service import ipd_beds_common_service as common
from app.modules.ipd_clinical.repository import ipd_clinical_repository as repo
from app.modules.ipd_clinical.entity.ipd_clinical_entity import PLACED, WARD_JOINS  # noqa: F401


def clinic_zone(conn, tenant_id: str) -> ZoneInfo:
    row = repo.clinic_timezone(conn, tenant_id)
    try:
        return ZoneInfo((row and row["timezone"]) or "Asia/Kolkata")
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo("Asia/Kolkata")


def local(at: datetime, zone: ZoneInfo) -> datetime:
    """A stored UTC wall-clock time on the clinic's own clock."""
    return at.replace(tzinfo=UTC).astimezone(zone)


def placed(row: dict) -> dict:
    """patientName, ward and bedNumber of a joined row."""
    if row["patient_name"] is None or row["joined_bed_id"] is None:
        raise ApiError(500, "Internal server error")  # NestJS reads through the missing relation
    return {"patientName": row["patient_name"], "ward": row["ward_name"] or "",
            "bedNumber": row["bed_number"]}


def writable_admission(conn, request, user, admission_id: str, closed: str | None) -> dict:
    """The admission in scope with its patient and bed. With `closed`, it must still be open
    for charting."""
    where = ["admission.id = :id", 'admission."tenantId" = :tenant',
             'admission."deletedAt" IS NULL']
    params = {"id": admission_id, "tenant": user.tenant_id}
    common.branch_condition(conn, request, user, 'admission."branchId"', where, params)
    row = repo.find_writable_admission(conn, where, params)
    if not row:
        raise ApiError(404, "Admission not found")
    if closed and row["status"] != "Active":
        raise common.conflict(closed)
    return row


def list_rows(conn, request, user, table: str, admission_id, order: str, limit: int,
              extra: tuple = (), **params) -> list[dict]:
    """A chart table's rows within the tenant and the caller's branches."""
    where = ['t."tenantId" = :tenant', 't."deletedAt" IS NULL', *extra]
    params["tenant"] = user.tenant_id
    common.branch_condition(conn, request, user, 't."branchId"', where, params)
    if admission_id:
        where.append('t."admissionId" = :admission')
        params["admission"] = admission_id
    return repo.list_chart_rows(conn, table, where, order, limit, params)
