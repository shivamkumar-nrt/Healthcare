"""SQL for the consultation invoice that booking, starting and cancelling a visit touch."""

from sqlalchemy import text

from app.modules.appointments.repository import appointments_repository as db


def currency_row(conn, tenant_id: str) -> dict | None:
    return db.one(conn, 'SELECT "defaultCurrency" FROM payment_gateway_settings WHERE "tenantId" ='
                        ' :tenant AND "deletedAt" IS NULL LIMIT 1', {"tenant": tenant_id})


def insert_gateway_settings(conn, tenant_id: str) -> None:
    conn.execute(text('INSERT INTO payment_gateway_settings ("tenantId") VALUES (:tenant)'),
                 {"tenant": tenant_id})


def invoice_exists(conn, key: dict) -> dict | None:
    return db.one(conn, 'SELECT id FROM patient_invoices WHERE "tenantId" = :tenant'
                        ' AND "appointmentId" = :id AND "deletedAt" IS NULL LIMIT 1', key)


def doctor_profile(conn, doctor_id: str) -> dict | None:
    return db.one(conn, 'SELECT * FROM user_profiles WHERE "userId" = :user'
                        ' AND "deletedAt" IS NULL', {"user": doctor_id})


def appointment_service_lines(conn, key: dict) -> list[dict]:
    return db.rows(conn, 'SELECT * FROM appointment_services WHERE "tenantId" = :tenant'
                         ' AND "appointmentId" = :id AND "deletedAt" IS NULL'
                         ' ORDER BY "sortOrder"', key)


def last_invoice_number(conn, like: str) -> dict | None:
    return db.one(conn, 'SELECT "invoiceNumber" FROM patient_invoices WHERE "invoiceNumber"'
                        ' LIKE :like AND "deletedAt" IS NULL ORDER BY "invoiceNumber" DESC'
                        " LIMIT 1", {"like": like})


def insert_invoice(conn, params: dict):
    return conn.execute(text(
        'INSERT INTO patient_invoices ("tenantId", "patientId", "appointmentId", "branchId",'
        ' "invoiceNumber", "invoiceDate", "dueDate", currency, status, subtotal, discount,'
        ' tax, total, "amountPaid", "amountDue", "paidAt", "createdByUserId",'
        ' "updatedByUserId") VALUES (:tenant, :patient, :id, :branch, :number, :now, :due,'
        " :currency, :status, :subtotal, 0, :tax, :total, 0, :total, :paid, :actor, :actor)"
        " RETURNING id"), params).scalar_one()


def insert_invoice_item(conn, tenant_id: str, invoice_id, item: dict) -> None:
    names = ", ".join(f'"{k}"' for k in item)
    conn.execute(text(
        f'INSERT INTO patient_invoice_items ("tenantId", "invoiceId", {names}) VALUES'
        f" (:tenant, :invoice, {', '.join(f':{k}' for k in item)})"),
        {"tenant": tenant_id, "invoice": invoice_id, **item})


def insert_invoice_item_returning(conn, tenant_id: str, invoice_id, item: dict):
    names = ", ".join(f'"{k}"' for k in item)
    return conn.execute(text(
        f'INSERT INTO patient_invoice_items ("tenantId", "invoiceId", {names}) VALUES'
        f" (:tenant, :invoice, {', '.join(f':{k}' for k in item)}) RETURNING id"),
        {"tenant": tenant_id, "invoice": invoice_id, **item}).scalar_one()


def invoice_of_appointment(conn, tenant_id: str, appointment_id: str) -> dict | None:
    return db.one(conn, 'SELECT * FROM patient_invoices WHERE "appointmentId" = :id AND'
                        ' "tenantId" = :tenant AND "deletedAt" IS NULL LIMIT 1',
                  {"id": appointment_id, "tenant": tenant_id})


def pending_refund(conn, key: dict) -> dict | None:
    return db.one(conn, 'SELECT id FROM patient_refunds WHERE "invoiceId" = :invoice'
                        ' AND "tenantId" = :tenant AND status::text = \'pending\''
                        ' AND "deletedAt" IS NULL LIMIT 1', key)


def primary_branch(conn, user_id: str, tenant_id: str) -> dict | None:
    return db.one(conn, 'SELECT "branchId" FROM user_branch_assignments WHERE "userId"'
                        ' = :user AND "tenantId" = :tenant AND "deletedAt" IS NULL'
                        ' ORDER BY "isPrimary" DESC, "createdAt" LIMIT 1',
                  {"user": user_id, "tenant": tenant_id})


def insert_refund(conn, params: dict) -> None:
    conn.execute(text(
        'INSERT INTO patient_refunds ("tenantId", "invoiceId", "branchId", amount, status,'
        " reason) VALUES (:tenant, :invoice, :branch, :amount, 'pending', :reason)"), params)


def mark_refund_pending(conn, params: dict) -> None:
    conn.execute(text(
        'UPDATE patient_invoices SET "refundStatus" = \'pending\', status = \'refunded_pending\','
        ' "updatedByUserId" = :user, "updatedAt" = now() WHERE id = :invoice'), params)


def patient_name(conn, tenant_id: str, patient_id: str) -> dict | None:
    return db.one(conn, 'SELECT p."fullName" FROM patient_tenant_links l JOIN patients p ON'
                        ' p.id = l."patientId" AND p."deletedAt" IS NULL WHERE l."tenantId" ='
                        ' :tenant AND l."patientId" = :patient AND l."deletedAt" IS NULL',
                  {"tenant": tenant_id, "patient": patient_id})


def insert_refund_log(conn, params: dict) -> None:
    conn.execute(text(
        'INSERT INTO activity_logs ("tenantId", "actorUserId", "actorNamespace", action,'
        ' "entityType", "entityId", "newData") VALUES (:tenant, :user, \'tenant\','
        " 'CREATE', 'billing_refund', :invoice, CAST(:data AS jsonb))"), params)


def lock_invoice(conn, tenant_id: str, appointment_id: str) -> dict | None:
    return db.one(conn, 'SELECT * FROM patient_invoices WHERE "tenantId" = :tenant AND'
                        ' "appointmentId" = :id AND "deletedAt" IS NULL LIMIT 1 FOR UPDATE',
                  {"tenant": tenant_id, "id": appointment_id})


def invoice_items(conn, tenant_id: str, invoice_id) -> list[dict]:
    return db.rows(conn, 'SELECT * FROM patient_invoice_items WHERE "tenantId" = :tenant'
                         ' AND "invoiceId" = :invoice AND "deletedAt" IS NULL',
                   {"tenant": tenant_id, "invoice": invoice_id})


def delete_invoice_item(conn, item_id) -> None:
    conn.execute(text("DELETE FROM patient_invoice_items WHERE id = :id"), {"id": item_id})


def update_item_tax(conn, item: dict) -> None:
    conn.execute(text(
        'UPDATE patient_invoice_items SET "taxTreatment" = :taxTreatment,'
        ' "gstPercent" = :gstPercent, "taxableAmount" = :taxableAmount,'
        ' "cgstAmount" = :cgstAmount, "sgstAmount" = :sgstAmount WHERE id = :id'),
        {k: item[k] for k in ("id", "taxTreatment", "gstPercent", "taxableAmount",
                              "cgstAmount", "sgstAmount")})


def update_totals(conn, params: dict) -> None:
    conn.execute(text(
        'UPDATE patient_invoices SET subtotal = :subtotal, discount = :discount, tax = :tax,'
        ' total = :total, "amountDue" = :due, status = :status, "paidAt" = CASE WHEN :paid_now'
        ' THEN COALESCE("paidAt", now()) END, "updatedByUserId" = :user, "updatedAt" = now()'
        " WHERE id = :id"), params)
