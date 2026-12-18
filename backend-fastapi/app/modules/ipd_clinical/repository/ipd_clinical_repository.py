"""IPD clinical chart SQL: the admission a chart row is shown with, and the chart tables."""

from sqlalchemy.engine import Connection

from app.modules.ipd_beds.service import ipd_beds_common_service as common
from app.modules.ipd_clinical.entity.ipd_clinical_entity import CHART_COLUMNS, WARD_JOINS


def chart_from(table: str) -> str:
    """FROM clause for a chart table aliased `t`, with its admission and patient."""
    return (f' FROM {table} t LEFT JOIN ipd_admissions admission ON admission.id = t."admissionId"'
            ' AND admission."deletedAt" IS NULL' + WARD_JOINS +
            ' LEFT JOIN patients patient ON patient.id = t."patientId"'
            ' AND patient."deletedAt" IS NULL')


def clinic_timezone(conn: Connection, tenant_id: str) -> dict | None:
    return common.one(conn, 'SELECT timezone FROM branding_settings WHERE "tenantId" = :t LIMIT 1',
                      t=tenant_id)


def find_writable_admission(conn: Connection, where: list[str], params: dict) -> dict | None:
    return common.one(
        conn, 'SELECT admission.*, patient."fullName" AS patient_name, bed.id AS joined_bed_id,'
        ' bed."bedNumber" AS bed_number, ward.name AS ward_name FROM ipd_admissions admission'
        ' LEFT JOIN patients patient ON patient.id = admission."patientId"'
        ' AND patient."deletedAt" IS NULL' + WARD_JOINS +
        f" WHERE {' AND '.join(where)}", **params)


def list_chart_rows(conn: Connection, table: str, where: list[str], order: str, limit: int,
                    params: dict) -> list[dict]:
    return common.rows(
        conn, f"SELECT t.*, {CHART_COLUMNS}{chart_from(table)} WHERE {' AND '.join(where)}"
        f" ORDER BY {order} LIMIT :limit", limit=limit, **params)


def lock_dose(conn: Connection, where: list[str], params: dict) -> dict | None:
    return common.one(
        conn, f"SELECT t.*, {CHART_COLUMNS}"
        f"{chart_from('ipd_medication_administrations')}"
        f" WHERE {' AND '.join(where)} FOR UPDATE OF t", **params)


def insert_vital_record(conn: Connection, values: dict) -> dict:
    return common.insert(conn, "ipd_vital_records", values)


def update_dose(conn: Connection, record: dict, changes: dict) -> dict:
    return common.update(conn, "ipd_medication_administrations", record, changes)


def insert_nursing_note(conn: Connection, values: dict) -> dict:
    return common.insert(conn, "ipd_nursing_notes", values)
