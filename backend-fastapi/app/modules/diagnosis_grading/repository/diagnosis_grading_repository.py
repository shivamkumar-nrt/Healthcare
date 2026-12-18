"""All SQL for diagnosis gradings. Receives an open connection; owns no transactions."""

import json

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.diagnosis_grading.entity.diagnosis_grading_entity import SELECT, TABLE


def find_appointment(conn: Connection, tenant_id: str, appointment_id: str):
    return conn.execute(
        text('SELECT "patientId", "appointmentDate" FROM appointments WHERE id = :id'
             ' AND "tenantId" = :tenant AND "deletedAt" IS NULL'),
        {"id": appointment_id, "tenant": tenant_id},
    ).mappings().first()


def find_for_appointment(conn: Connection, tenant_id: str, appointment_id: str) -> list:
    return conn.execute(
        text(SELECT + ' WHERE "appointmentId" = :id AND "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL ORDER BY "createdAt"'),
        {"id": appointment_id, "tenant": tenant_id},
    ).mappings().all()


def find_catalogued(conn: Connection, tenant_id: str, description: str, code):
    """The catalogue's own answer, for what the client did not say."""
    return conn.execute(
        text('SELECT category, "severeByDefinition" FROM medical_diagnosis_catalog WHERE'
             ' ("tenantId" = :tenant OR "tenantId" IS NULL)'
             ' AND LOWER(description) = :description'
             + (" AND code = :code" if code else "") + " LIMIT 1"),
        {"tenant": tenant_id, "description": description.lower(), "code": code},
    ).mappings().first()


def delete_for_appointment(conn: Connection, tenant_id: str, appointment_id: str) -> None:
    conn.execute(
        text(f'DELETE FROM {TABLE} WHERE "appointmentId" = :id'
             ' AND "tenantId" = :tenant'), {"id": appointment_id, "tenant": tenant_id})


def insert(conn: Connection, values: dict):
    return conn.execute(
        text(f'INSERT INTO {TABLE} ("tenantId", "appointmentId",'
             ' "patientId", "diagnosisDescription", "diagnosisCode", category, scores,'
             ' "generatedText", "severeByDefinition", "assessedAt", "createdAt") VALUES'
             " (:tenant, :appointment, :patient, :description, :code, :category,"
             " CAST(:scores AS jsonb), :generated, :severe, :assessed,"
             " clock_timestamp()) RETURNING id"),
        {**values, "scores": json.dumps(values["scores"])},
    ).scalar_one()
