"""All SQL for pharmacy automation. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core.pharmacy_common import fetch_all, fetch_one


# ---------------------------------------------------------------- job runs / settings

def job_runs_for_tenant(conn: Connection, tenant: str) -> list[dict]:
    return fetch_all(
        conn, 'SELECT * FROM pharmacy_job_runs WHERE "tenantId" = :t AND "deletedAt" IS NULL',
        t=tenant)


def tenant_ids(conn: Connection) -> list[dict]:
    return fetch_all(conn, 'SELECT id FROM tenants WHERE "deletedAt" IS NULL')


def last_run_on(conn: Connection, tenant: str, job: str):
    return fetch_one(conn, 'SELECT "lastRunOn" FROM pharmacy_job_runs WHERE'
                           ' "tenantId" = :t AND job = :j AND "deletedAt" IS NULL',
                     t=tenant, j=job)


def alert_settings_row(conn: Connection, tenant: str):
    return fetch_one(conn, 'SELECT "alertSettings" FROM pharmacy_pos_settings'
                           ' WHERE "tenantId" = :t AND "deletedAt" IS NULL', t=tenant)


def find_job_run(conn: Connection, tenant: str, job: str):
    return fetch_one(conn, 'SELECT * FROM pharmacy_job_runs WHERE "tenantId" = :t'
                           ' AND job = :j AND "deletedAt" IS NULL', t=tenant, j=job)


def insert_system_activity(conn: Connection, params: dict) -> None:
    conn.execute(text(
        'INSERT INTO activity_logs ("tenantId", "actorUserId", "actorNamespace", action,'
        ' "entityType", "entityId", "oldData", "newData", "requestId", ip, "userAgent")'
        " VALUES (:t, :u, 'tenant', :a, :et, :ei, NULL, CAST(:n AS jsonb), :r, NULL, :r)"),
        params)


# ---------------------------------------------------------------- reservations

def due_reservations(conn: Connection, tenant: str, now):
    return fetch_all(
        conn, 'SELECT * FROM pharmacy_stock_reservations WHERE "tenantId" = :t AND'
              " status::text IN ('Held', 'Paid') AND \"expiresAt\" <= :now AND"
              ' "deletedAt" IS NULL ORDER BY "createdAt" LIMIT 500 FOR UPDATE',
        t=tenant, now=now)


def supersede_payment_links(conn: Connection, tenant: str, reservation_id: str) -> None:
    conn.execute(text(
        "UPDATE pharmacy_payment_links SET status = 'superseded', \"updatedAt\" = now()"
        ' WHERE "tenantId" = :t AND "subjectType" = \'reservation\' AND "subjectId" = :r'
        " AND status = 'created' AND \"deletedAt\" IS NULL"),
        {"t": tenant, "r": reservation_id})


# ---------------------------------------------------------------- expiry

def expired_active_batches(conn: Connection, tenant: str, today: str):
    return fetch_all(
        conn, 'SELECT * FROM pharmacy_medicine_batches WHERE "tenantId" = :t'
              " AND status::text = 'Active' AND \"expiryDate\" <= :d AND \"deletedAt\" IS NULL"
              " FOR UPDATE", t=tenant, d=today)


def near_expiry_batches(conn: Connection, tenant: str, today: str, horizon: str):
    return fetch_all(
        conn, 'SELECT b."batchNo", b."expiryDate", b."stockQty", b."purchasePrice",'
              ' m.name AS "medicineName" FROM pharmacy_medicine_batches b'
              ' LEFT JOIN pharmacy_medicines m ON m.id = b."medicineId"'
              ' AND m."deletedAt" IS NULL WHERE b."tenantId" = :t'
              " AND b.status::text = 'Active' AND b.\"stockQty\" > 0"
              ' AND b."expiryDate" > :today AND b."expiryDate" <= :horizon'
              ' AND b."deletedAt" IS NULL ORDER BY b."expiryDate" ASC',
        t=tenant, today=today, horizon=horizon)


# ---------------------------------------------------------------- refill reminders

def find_patient(conn: Connection, patient_id):
    return fetch_one(conn, 'SELECT * FROM patients WHERE id = :i AND "deletedAt" IS NULL',
                     i=patient_id)


def pending_reorder_exists(conn: Connection, tenant: str, prescription_id):
    return fetch_one(
        conn, 'SELECT 1 AS x FROM prescription_reorder_requests WHERE "tenantId" = :t'
              " AND \"prescriptionId\" = :p AND status::text = 'Pending'"
              ' AND "deletedAt" IS NULL', t=tenant, p=prescription_id)


def refill_message_sent(conn: Connection, tenant: str, patient_id, body: str):
    return fetch_one(conn, 'SELECT 1 AS x FROM patient_communications WHERE "tenantId" = :t'
                           ' AND "patientId" = :p AND "templateKey" = \'pharmacy_refill_reminder\''
                           ' AND body = :b AND "deletedAt" IS NULL LIMIT 1',
                     t=tenant, p=patient_id, b=body)


def tenant_slug(conn: Connection, tenant: str):
    return fetch_one(conn, 'SELECT slug FROM tenants WHERE id = :t AND "deletedAt" IS NULL',
                     t=tenant)


def refill_confirmation(conn: Connection, tenant: str, patient_id, medicine: str, run_out):
    return fetch_one(
        conn, 'SELECT 1 AS x FROM pharmacy_refill_confirmations WHERE "tenantId" = :t AND'
              ' "patientId" = :p AND "medicineName" = :m AND "runOutDate" = :r'
              ' AND "deletedAt" IS NULL LIMIT 1', t=tenant, p=patient_id, m=medicine, r=run_out)


def reminder_template(conn: Connection, tenant: str, event: str, language: str):
    return fetch_one(
        conn, 'SELECT subject, body FROM communication_templates WHERE "tenantId" = :t AND'
              " \"eventId\" = :e AND channel = 'whatsapp' AND language = :l AND \"isActive\""
              ' AND "deletedAt" IS NULL LIMIT 1', t=tenant, e=event, l=language)


# ---------------------------------------------------------------- scheduled reports

def due_report_schedules(conn: Connection, now, limit: int):
    return fetch_all(
        conn, 'SELECT * FROM pharmacy_report_schedules WHERE enabled AND "nextRunAt" <= :now'
              ' AND "deletedAt" IS NULL ORDER BY "nextRunAt" ASC LIMIT :n',
        now=now, n=limit)


def claim_report_schedule(conn: Connection, following, schedule_id: str, tenant: str, was) -> bool:
    return conn.execute(text(
        'UPDATE pharmacy_report_schedules SET "nextRunAt" = :next, "updatedAt" = now()'
        ' WHERE id = :id AND "tenantId" = :t AND enabled AND "nextRunAt" = :was'),
        {"next": following, "id": schedule_id, "t": tenant, "was": was}).rowcount == 1


# ---------------------------------------------------------------- course nudges

def course_dispenses(conn: Connection, tenant: str, since: str):
    return fetch_all(
        conn, 'SELECT tx."medicineId", tx."referenceId", tx."transactionDate",'
              ' m.name AS "medicineName" FROM pharmacy_stock_transactions tx'
              ' LEFT JOIN pharmacy_medicines m ON m.id = tx."medicineId"'
              ' AND m."deletedAt" IS NULL WHERE tx."tenantId" = :t'
              " AND tx.type::text = 'Dispensed' AND tx.\"referenceType\"::text = 'Prescription'"
              ' AND tx."transactionDate" >= CAST(:since AS timestamp)'
              ' AND tx."deletedAt" IS NULL ORDER BY tx."transactionDate" ASC, tx.id',
        t=tenant, since=f"{since} 00:00:00")


def prescription_patient(conn: Connection, tenant: str, appointment_id: str):
    return fetch_one(
        conn, 'SELECT a."patientId" FROM appointment_prescriptions p'
              ' JOIN appointments a ON a.id = p."appointmentId" AND a."deletedAt" IS NULL'
              ' WHERE p."tenantId" = :t AND p."appointmentId" = :a'
              ' AND p."deletedAt" IS NULL LIMIT 1', t=tenant, a=appointment_id)


def latest_prescribed_visit(conn: Connection, tenant: str, patient_id: str):
    return fetch_one(
        conn, 'SELECT a."appointmentDate" AS d FROM appointment_prescriptions p'
              ' JOIN appointments a ON a.id = p."appointmentId" AND a."deletedAt" IS NULL'
              ' WHERE p."tenantId" = :t AND a."patientId" = :p AND p."deletedAt" IS NULL'
              ' ORDER BY a."appointmentDate" DESC LIMIT 1',
        t=tenant, p=patient_id)


# ---------------------------------------------------------------- owner digest

def day_sales(conn: Connection, tenant: str, date_: str):
    return fetch_all(
        conn, 'SELECT s.id, s."totalAmount", s."dueAmount", s."paidAmount",'
              ' s."paymentMethod"::text AS method, b.name AS "branchName"'
              ' FROM pharmacy_pos_sales s LEFT JOIN branches b ON b.id = s."branchId"'
              ' AND b."deletedAt" IS NULL WHERE s."tenantId" = :t AND s.kind::text = \'Sale\''
              ' AND s."invoiceDate" = CAST(:d AS date) AND s."deletedAt" IS NULL'
              ' ORDER BY s."createdAt", s.id', t=tenant, d=date_)


def day_tenders(conn: Connection, tenant: str, date_: str):
    return fetch_all(
        conn, 'SELECT p.method::text AS method, p.amount, b.name AS "branchName"'
              ' FROM pharmacy_pos_sale_payments p JOIN pharmacy_pos_sales s'
              ' ON s.id = p."saleId" LEFT JOIN branches b ON b.id = s."branchId"'
              ' AND b."deletedAt" IS NULL WHERE p."tenantId" = :t AND s."tenantId" = :t'
              " AND s.kind::text = 'Sale' AND s.\"deletedAt\" IS NULL AND p.\"deletedAt\""
              ' IS NULL AND COALESCE(p."collectedOn", s."invoiceDate") = CAST(:d AS date)'
              ' ORDER BY p."createdAt", p.id', t=tenant, d=date_)


def sales_with_payments(conn: Connection, tenant: str, ids: list):
    return fetch_all(
        conn, 'SELECT DISTINCT "saleId" FROM pharmacy_pos_sale_payments WHERE "tenantId" = :t'
              ' AND "deletedAt" IS NULL AND "saleId" = ANY(CAST(:ids AS uuid[]))',
        t=tenant, ids=ids)


def sale_items(conn: Connection, ids: list):
    return fetch_all(
        conn, 'SELECT "saleId", "medicineName", qty, "totalAmount" FROM pharmacy_pos_sale_items'
              ' WHERE "deletedAt" IS NULL AND "saleId" = ANY(CAST(:ids AS uuid[]))'
              ' ORDER BY "createdAt", id', ids=ids)


def near_expiry_value(conn: Connection, tenant: str, date_: str, horizon: str):
    return fetch_one(
        conn, 'SELECT COALESCE(SUM("stockQty" * COALESCE("purchasePrice", 0)), 0) AS v'
              ' FROM pharmacy_medicine_batches WHERE "tenantId" = :t AND status::text ='
              " 'Active' AND \"stockQty\" > 0 AND \"expiryDate\" > CAST(:d AS date)"
              ' AND "expiryDate" <= CAST(:h AS date) AND "deletedAt" IS NULL',
        t=tenant, d=date_, h=horizon)


def stock_out_count(conn: Connection, tenant: str):
    return fetch_one(
        conn, 'SELECT count(*) AS n FROM pharmacy_medicines WHERE "tenantId" = :t'
              " AND \"isActive\" AND status::text = 'Out of Stock' AND \"deletedAt\" IS NULL",
        t=tenant)


def pending_indent_count(conn: Connection, tenant: str):
    return fetch_one(
        conn, 'SELECT count(*) AS n FROM pharmacy_indents WHERE "tenantId" = :t AND'
              " status::text IN ('Submitted', 'Approved', 'Partially Issued')"
              ' AND "deletedAt" IS NULL', t=tenant)
