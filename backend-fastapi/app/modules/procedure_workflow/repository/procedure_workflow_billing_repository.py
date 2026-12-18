"""All SQL for the bills a procedure sitting reaches. Runs on the caller's connection."""

import json

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.procedure_workflow.entity.procedure_workflow_entity import LIVE


def _any(column: str = "id") -> str:
    return f"{column} = ANY(CAST(:ids AS uuid[]))"


def patient_packages(conn: Connection, tenant_id: str, ids: list):
    return conn.execute(text(
        f'SELECT * FROM patient_packages WHERE "tenantId" = :tenant AND {_any()} AND {LIVE}'),
        {"tenant": tenant_id, "ids": ids}).mappings().all()


def advised_plans(conn: Connection, tenant_id: str, ids: list):
    return conn.execute(text(
        'SELECT "patientPackageId", "invoiceId" FROM patient_advised_plans WHERE "tenantId" ='
        f' :tenant AND {_any(chr(34) + "patientPackageId" + chr(34))} AND {LIVE}'),
        {"tenant": tenant_id, "ids": ids}).mappings().all()


def invoices_by_ids(conn: Connection, tenant_id: str, ids: list):
    return conn.execute(text(
        f'SELECT * FROM patient_invoices WHERE "tenantId" = :tenant AND {_any()} AND {LIVE}'),
        {"tenant": tenant_id, "ids": ids}).mappings().all()


def own_invoices(conn: Connection, tenant_id: str, markers: list):
    return conn.execute(text(
        f'SELECT * FROM patient_invoices WHERE "tenantId" = :tenant AND {LIVE}'
        " AND status NOT IN ('cancelled', 'refunded') AND notes LIKE ANY(:markers)"),
        {"tenant": tenant_id, "markers": markers},
    ).mappings().all()


def booking_group_appointments(conn: Connection, tenant_id: str, group_id):
    return conn.execute(text(
        'SELECT id, "visitType", status FROM appointments WHERE "tenantId" = :tenant AND'
        f' "bookingGroupId" = :group AND {LIVE} ORDER BY "createdAt"'),
        {"tenant": tenant_id, "group": group_id}).all()


def find_invoice(conn: Connection, tenant_id: str, invoice_id, lock: bool = False):
    return conn.execute(text(
        f'SELECT * FROM patient_invoices WHERE id = :id AND "tenantId" = :tenant AND {LIVE}'
        + (" FOR UPDATE" if lock else "")), {"id": invoice_id, "tenant": tenant_id},
    ).mappings().first()


def invoice_items(conn: Connection, tenant_id: str, invoice_id) -> list[dict]:
    rows = conn.execute(text(
        'SELECT * FROM patient_invoice_items WHERE "tenantId" = :tenant AND "invoiceId" = :id'
        f' AND {LIVE} ORDER BY "sortOrder"'), {"tenant": tenant_id, "id": invoice_id},
    ).mappings().all()
    return [dict(r) for r in rows]


def delete_items(conn: Connection, ids: list) -> None:
    conn.execute(text(f"DELETE FROM patient_invoice_items WHERE {_any()}"), {"ids": ids})


def item_by_id(conn: Connection, item_id) -> dict:
    return dict(conn.execute(
        text("SELECT * FROM patient_invoice_items WHERE id = :id"),
        {"id": item_id}).mappings().one())


def default_currency(conn: Connection, tenant_id: str):
    return conn.execute(text(
        'SELECT "defaultCurrency" FROM payment_gateway_settings WHERE "tenantId" = :tenant'
        f" AND {LIVE} LIMIT 1"), {"tenant": tenant_id}).first()


def appointment_branch(conn: Connection, tenant_id: str, appointment_id):
    return conn.execute(text(
        'SELECT "branchId" FROM appointments WHERE id = :id AND "tenantId" = :tenant'
        f" AND {LIVE}"), {"id": appointment_id, "tenant": tenant_id}).scalar()


def last_invoice_number(conn: Connection, prefix: str):
    return conn.execute(text(
        'SELECT "invoiceNumber" FROM patient_invoices WHERE "invoiceNumber" LIKE :prefix'
        f' AND {LIVE} ORDER BY "invoiceNumber" DESC LIMIT 1'),
        {"prefix": f"{prefix}%"}).scalar()


def latest_patient_branch(conn: Connection, tenant_id: str, patient_id):
    return conn.execute(text(
        'SELECT "branchId" FROM appointments WHERE "tenantId" = :tenant AND "patientId" = :patient'
        f' AND "branchId" IS NOT NULL AND {LIVE} ORDER BY "appointmentDate" DESC,'
        ' "createdAt" DESC LIMIT 1'), {"tenant": tenant_id, "patient": patient_id}).scalar()


def branch_ids(conn: Connection, tenant_id: str) -> list:
    return conn.execute(text(
        f'SELECT id FROM branches WHERE "tenantId" = :tenant AND {LIVE} LIMIT 2'),
        {"tenant": tenant_id}).scalars().all()


def invoice_id_by_marker(conn: Connection, tenant_id: str, marker: str):
    return conn.execute(text(
        'SELECT id FROM patient_invoices WHERE "tenantId" = :tenant AND "appointmentId" IS'
        f" NULL AND notes LIKE :marker AND {LIVE} LIMIT 1"),
        {"tenant": tenant_id, "marker": f"%{marker}%"}).scalar()


def visit_invoice(conn: Connection, tenant_id: str, appointment_id):
    return conn.execute(text(
        'SELECT * FROM patient_invoices WHERE "tenantId" = :tenant AND "appointmentId" ='
        f" :appointment AND {LIVE} LIMIT 1"),
        {"tenant": tenant_id, "appointment": appointment_id}).mappings().first()


def visit_invoice_id(conn: Connection, tenant_id: str, appointment_id):
    return conn.execute(text(
        'SELECT id FROM patient_invoices WHERE "tenantId" = :tenant AND "appointmentId" ='
        f" :appointment AND {LIVE} LIMIT 1"),
        {"tenant": tenant_id, "appointment": appointment_id}).scalar()


def group_sittings(conn: Connection, tenant_id: str, group_id):
    return conn.execute(text(
        'SELECT * FROM procedure_scheduled_cases WHERE "tenantId" = :tenant AND'
        f' "bookingGroupId" = :group AND {LIVE}'),
        {"tenant": tenant_id, "group": group_id}).mappings().all()


def procedure(conn: Connection, procedure_id):
    return conn.execute(text(f"SELECT * FROM procedure_catalog WHERE id = :id AND {LIVE}"),
                        {"id": procedure_id}).mappings().first()


def sitting(conn: Connection, tenant_id: str, case_id):
    return conn.execute(text(
        'SELECT * FROM procedure_scheduled_cases WHERE id = :id AND "tenantId" = :tenant'
        f" AND {LIVE}"), {"id": case_id, "tenant": tenant_id}).mappings().first()


def log_invoice_cancel(conn: Connection, tenant_id: str, actor, invoice_id) -> None:
    conn.execute(text(
        'INSERT INTO activity_logs ("tenantId", "actorUserId", "actorNamespace", action,'
        ' "entityType", "entityId", "newData") VALUES (:tenant, :user, \'tenant\','
        " 'STATUS_CHANGE', 'billing_invoice', :entity, CAST(:new AS jsonb))"),
        {"tenant": tenant_id, "user": actor, "entity": str(invoice_id),
         "new": json.dumps({"operation": "cancel"})})
