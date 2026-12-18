"""All SQL for the AI history: open items, settings and the stored summary."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.patient_journey.repository.patient_journey_common_repository import insert, rows


def pending_lab_tests(conn: Connection, pending: list, **params) -> list[dict]:
    return rows(
        conn, 'SELECT i."testName" FROM lab_orders o JOIN lab_order_items i'
        ' ON i."orderId" = o.id WHERE o."patientId" = :patient AND o."tenantId" = :tenant'
        " AND o.status = ANY(:pending)", **params, pending=pending)


def active_packages(conn: Connection, **params) -> list[dict]:
    return rows(
        conn, 'SELECT "sittingsPurchased", "sittingsCompleted" FROM patient_packages'
        ' WHERE "patientId" = :patient AND "tenantId" = :tenant AND status = \'active\''
        ' AND "deletedAt" IS NULL', **params)


def feature_toggles(conn: Connection, tenant_id: str):
    return conn.execute(
        text('SELECT "featureToggles" FROM ai_reporting_settings'
             ' WHERE "tenantId" = :t AND "deletedAt" IS NULL'), {"t": tenant_id}).first()


def insert_settings(conn: Connection, tenant_id: str, scopes: str, features: str) -> None:
    conn.execute(
        text('INSERT INTO ai_reporting_settings ("tenantId", enabled, "dataScopes",'
             ' "featureToggles") VALUES (:t, true, CAST(:s AS jsonb),'
             " CAST(:f AS jsonb))"),
        {"t": tenant_id, "s": scopes, "f": features})


def gemini_report_model(conn: Connection):
    return conn.execute(
        text('SELECT "geminiReportModel" FROM ai_provider_settings WHERE "tenantId" IS NULL'
             ' AND "deletedAt" IS NULL LIMIT 1')).scalar()


def update_summary(conn: Connection, values: dict) -> int:
    return conn.execute(
        text('UPDATE patient_journey_summaries SET points = CAST(:points AS jsonb),'
             ' provider = :provider, model = :model,'
             ' "sourceAppointmentId" = :sourceAppointmentId,'
             ' "sourceRecordCount" = :sourceRecordCount, "generatedAt" = :generatedAt,'
             ' "updatedAt" = now() WHERE "patientId" = :patient AND "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL'),
        values).rowcount


def insert_summary(conn: Connection, values: dict) -> None:
    insert(conn, "patient_journey_summaries", values)
