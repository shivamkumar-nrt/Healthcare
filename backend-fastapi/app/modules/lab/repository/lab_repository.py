"""All SQL for the lab. Receives an open connection; owns no transactions."""

import json

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.ipd_beds.repository.ipd_beds_repository import insert, one, rows  # noqa: F401  (insert is re-exported)


# -- generic writes --

def save(conn: Connection, table: str, row: dict, changes: dict) -> dict:
    """TypeORM save: changed columns only. The lab's `updatedAt` never moves."""
    changed = {k: v for k, v in changes.items() if row[k] != v}
    if changed:
        sets = ", ".join(f'"{k}" = :{k}' for k in changed)
        conn.execute(text(f"UPDATE {table} SET {sets} WHERE id = :_id"),
                     {**changed, "_id": row["id"]})
        row.update(changed)
    return row


# -- people --

def profile_name_row(conn: Connection, user_id) -> dict | None:
    return one(conn, 'SELECT "firstName", "lastName" FROM user_profiles WHERE "userId" = :u'
                     ' AND "deletedAt" IS NULL LIMIT 1', u=user_id)


def find_patient(conn: Connection, patient_id) -> dict | None:
    return one(conn, 'SELECT * FROM patients WHERE id = :i AND "deletedAt" IS NULL', i=patient_id)


def patient_linked(conn: Connection, tenant: str, patient_id: str) -> dict | None:
    return one(conn, 'SELECT id FROM patient_tenant_links WHERE "patientId" = :p AND "tenantId" ='
                     ' :t AND "deletedAt" IS NULL LIMIT 1', p=patient_id, t=tenant)


def tenant_doctor(conn: Connection, tenant: str, doctor_id: str) -> dict | None:
    return one(conn, 'SELECT id FROM users WHERE id = :i AND "tenantId" = :t AND "userType" ='
                     ' \'TENANT\' AND "deletedAt" IS NULL', i=doctor_id, t=tenant)


# -- orders --

def find_order_row(conn: Connection, tenant: str, order_id: str, lock: bool = False):
    return one(conn, 'SELECT * FROM lab_orders WHERE id = :i AND "tenantId" = :t'
                     f"{' FOR UPDATE' if lock else ''}", i=order_id, t=tenant)


def patients_by_ids(conn: Connection, ids: list) -> list[dict]:
    return rows(conn, "SELECT * FROM patients WHERE id = ANY(CAST(:ids AS uuid[]))"
                      ' AND "deletedAt" IS NULL', ids=ids)


def users_by_ids(conn: Connection, ids: list) -> list[dict]:
    return rows(conn, "SELECT id, email FROM users WHERE id = ANY(CAST(:ids AS uuid[]))"
                      ' AND "deletedAt" IS NULL', ids=ids)


def profiles_by_user_ids(conn: Connection, ids: list) -> list[dict]:
    return rows(conn, 'SELECT "userId", "firstName", "lastName" FROM user_profiles WHERE'
                      ' "userId" = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL', ids=ids)


def items_by_orders(conn: Connection, ids: list) -> list[dict]:
    return rows(conn, 'SELECT * FROM lab_order_items WHERE "orderId" = ANY(:ids)', ids=ids)


def tests_by_ids(conn: Connection, ids: list) -> list[dict]:
    return rows(conn, "SELECT * FROM lab_tests WHERE id = ANY(:ids)", ids=ids)


def results_by_items(conn: Connection, ids: list) -> list[dict]:
    return rows(conn, 'SELECT * FROM lab_result_entries WHERE "orderItemId" ='
                      " ANY(CAST(:ids AS uuid[]))", ids=ids)


def documents_by_ids(conn: Connection, ids: list) -> list[dict]:
    return rows(
        conn, 'SELECT d.id, f."storagePath" FROM patient_documents d LEFT JOIN file_manager_files f'
              ' ON f.id = d."fileId" AND f."deletedAt" IS NULL WHERE d.id ='
              ' ANY(CAST(:ids AS uuid[])) AND d."deletedAt" IS NULL', ids=ids)


def timeline_by_orders(conn: Connection, ids: list) -> list[dict]:
    return rows(conn, 'SELECT * FROM lab_order_timeline WHERE "orderId" = ANY(:ids)'
                      ' ORDER BY "timestamp"', ids=ids)


def test_taxes(conn: Connection, tenant: str, ids: list) -> list[dict]:
    return rows(conn, 'SELECT id, "taxRateId", "gstPercent", "taxTreatment" FROM'
                      ' lab_tests WHERE "tenantId" = :t AND id = ANY(:ids)', t=tenant, ids=ids)


def orders_of_tenant(conn: Connection, tenant: str) -> list[dict]:
    return rows(conn, 'SELECT * FROM lab_orders WHERE "tenantId" = :t', t=tenant)


def paginate_orders(conn: Connection, query: dict, config, where: list, tenant: str):
    return paginate(conn, query, config, select="o.id", source="lab_orders o",
                    where=where, params={"tenant": tenant})


def orders_by_ids(conn: Connection, ids: list) -> list[dict]:
    return rows(conn, "SELECT * FROM lab_orders WHERE id = ANY(:ids)", ids=ids)


def set_order_sample(conn: Connection, order_id: str, sample_id: str) -> None:
    conn.execute(text('UPDATE lab_orders SET "sampleId" = :s WHERE id = :i'),
                 {"s": sample_id, "i": order_id})


def set_order_date(conn: Connection, order_id: str, day) -> None:
    conn.execute(text('UPDATE lab_orders SET "orderDate" = :d WHERE id = :i'),
                 {"d": day, "i": order_id})


def delete_items(conn: Connection, ids: list) -> None:
    conn.execute(text("DELETE FROM lab_order_items WHERE id = ANY(CAST(:ids AS uuid[]))"),
                 {"ids": ids})


def acknowledge_order(conn: Connection, order_id: str, at, user_id, name) -> None:
    conn.execute(text(
        'UPDATE lab_orders SET "reportAcknowledgedAt" = :at, "reportAcknowledgedBy" = :u,'
        ' "reportAcknowledgedByName" = :n WHERE id = :i'),
        {"at": at, "u": user_id, "n": name, "i": order_id})


def set_items_status(conn: Connection, order_id: str, status: str) -> None:
    conn.execute(text('UPDATE lab_order_items SET status = :s WHERE "orderId" = :i'),
                 {"s": status, "i": order_id})


def set_observations(conn: Connection, order_id: str, observations: str) -> None:
    conn.execute(text('UPDATE lab_orders SET "labObservations" = :o WHERE id = :i'),
                 {"o": observations, "i": order_id})


def set_item_processing(conn: Connection, item_id) -> None:
    conn.execute(text("UPDATE lab_order_items SET status = 'Processing' WHERE id = :i"),
                 {"i": item_id})


def set_order_processing(conn: Connection, order_id: str) -> None:
    conn.execute(text("UPDATE lab_orders SET status = 'Processing' WHERE id = :i"),
                 {"i": order_id})


def verify_items(conn: Connection, ids: list, at) -> None:
    conn.execute(text(
        "UPDATE lab_order_items SET status = 'Completed', \"verifiedAt\" = :at"
        " WHERE id = ANY(CAST(:ids AS uuid[]))"), {"at": at, "ids": ids})


def report_ready(conn: Connection, order_id: str, day, at, user_id) -> None:
    conn.execute(text(
        'UPDATE lab_orders SET status = \'Report Ready\', "completedDate" = :day,'
        ' "reportReadyAt" = :at, "verifiedBy" = :u WHERE id = :i'),
        {"day": day, "at": at, "u": user_id, "i": order_id})


def set_status_verifier(conn: Connection, order_id: str, status: str, user_id) -> None:
    conn.execute(text('UPDATE lab_orders SET status = :s, "verifiedBy" = :u WHERE id = :i'),
                 {"s": status, "u": user_id, "i": order_id})


def set_report_file(conn: Connection, order_id: str, url: str, name: str, at) -> None:
    conn.execute(text(
        'UPDATE lab_orders SET "reportFileUrl" = :url, "reportFileName" = :name,'
        ' "reportUploadedAt" = :at WHERE id = :i'),
        {"url": url, "name": name, "at": at, "i": order_id})


def set_report_sent(conn: Connection, order_id: str, status: str, at) -> None:
    conn.execute(text('UPDATE lab_orders SET status = :s, "reportSentAt" = :at WHERE id = :i'),
                 {"s": status, "at": at, "i": order_id})


def set_order_totals(conn: Connection, order_id, subtotal, discount, total) -> None:
    conn.execute(text('UPDATE lab_orders SET subtotal = :s, discount = :d, "totalAmount" = :a'
                      " WHERE id = :i"),
                 {"s": subtotal, "d": discount, "a": total, "i": order_id})


def set_order_totals_keep_discount(conn: Connection, order_id, subtotal, total) -> None:
    conn.execute(text('UPDATE lab_orders SET subtotal = :s, "totalAmount" = :a WHERE id = :i'),
                 {"s": subtotal, "a": total, "i": order_id})


# -- samples --

def latest_sample(conn: Connection, tenant: str, order_id: str) -> dict | None:
    # TypeORM's DESC leaves PostgreSQL's default: a never-collected sample first.
    return one(conn, 'SELECT * FROM lab_samples WHERE "labOrderId" = :o AND "tenantId" = :t'
                     ' ORDER BY "collectionDate" DESC, id DESC LIMIT 1', o=order_id, t=tenant)


def latest_sample_of_day(conn: Connection, prefix: str) -> dict | None:
    return one(conn, "SELECT id FROM lab_samples WHERE id LIKE :p ORDER BY id DESC LIMIT 1",
               p=prefix)


def find_sample(conn: Connection, tenant: str, sample_id: str) -> dict | None:
    return one(conn, 'SELECT * FROM lab_samples WHERE id = :i AND "tenantId" = :t',
               i=sample_id, t=tenant)


def sample_timeline(conn: Connection, ids: list) -> list[dict]:
    return rows(conn, 'SELECT * FROM lab_sample_timeline WHERE "sampleId" = ANY(:ids)'
                      ' ORDER BY "timestamp"', ids=ids)


def paginate_samples(conn: Connection, query: dict, config, tenant: str):
    return paginate(conn, query, config, select="s.id", source="lab_samples s",
                    where=['s."tenantId" = :tenant'], params={"tenant": tenant})


def samples_by_ids(conn: Connection, ids: list) -> list[dict]:
    return rows(conn, "SELECT * FROM lab_samples WHERE id = ANY(:ids)", ids=ids)


def sample_statuses(conn: Connection, tenant: str) -> list[dict]:
    return rows(conn, 'SELECT status FROM lab_samples WHERE "tenantId" = :t', t=tenant)


# -- catalogue --

def tenant_slug(conn: Connection, tenant: str):
    return conn.execute(text("SELECT slug FROM tenants WHERE id = :t"), {"t": tenant}).scalar()


def ids_with_prefix(conn: Connection, table: str, tenant: str, prefix: str) -> list[dict]:
    """`table` is a name from code."""
    return rows(conn, f'SELECT id FROM {table} WHERE "tenantId" = :t AND id LIKE :p',
                t=tenant, p=prefix)


def picker_patients(conn: Connection, tenant: str) -> list[dict]:
    return rows(
        conn, 'SELECT p.id, p."fullName", p."dateOfBirth", p.gender FROM patient_tenant_links l'
              ' LEFT JOIN patients p ON p.id = l."patientId" AND p."deletedAt" IS NULL'
              ' WHERE l."tenantId" = :t AND l."deletedAt" IS NULL'
              ' ORDER BY l."createdAt" DESC', t=tenant)


def picker_doctors(conn: Connection, tenant: str) -> list[dict]:
    return rows(
        conn, 'SELECT u.id, p."firstName", p."lastName" FROM users u JOIN user_profiles p'
              ' ON p."userId" = u.id AND p."deletedAt" IS NULL WHERE u."tenantId" = :t'
              ' AND u."userType" = \'TENANT\' AND u."isActive" AND u."deletedAt" IS NULL'
              ' ORDER BY u."createdAt" DESC', t=tenant)


def distinct_values(conn: Connection, tenant: str, column: str) -> list[dict]:
    """`column` is a name from code."""
    return rows(conn, f'SELECT "{column}" AS v FROM lab_tests WHERE "tenantId" = :t', t=tenant)


def find_test(conn: Connection, tenant: str, test_id: str) -> dict | None:
    return one(conn, 'SELECT * FROM lab_tests WHERE id = :i AND "tenantId" = :t',
               i=test_id, t=tenant)


def tests_of_order(conn: Connection, tenant: str, ids: list) -> list[dict]:
    return rows(conn, 'SELECT * FROM lab_tests WHERE id = ANY(:ids) AND "tenantId" = :t',
                ids=ids, t=tenant)


def tests_of_tenant(conn: Connection, tenant: str) -> list[dict]:
    return rows(conn, 'SELECT * FROM lab_tests WHERE "tenantId" = :t', t=tenant)


def parameters_of_tests(conn: Connection, ids: list) -> list[dict]:
    return rows(conn, 'SELECT * FROM lab_test_parameters WHERE "testId" = ANY(:ids)', ids=ids)


def parameters_of_test(conn: Connection, test_id: str) -> list[dict]:
    return rows(conn, 'SELECT * FROM lab_test_parameters WHERE "testId" = :t', t=test_id)


def parameter_names(conn: Connection, test_id: str) -> list[dict]:
    return rows(conn, 'SELECT name FROM lab_test_parameters WHERE "testId" = :t', t=test_id)


def delete_parameters(conn: Connection, test_id: str) -> None:
    conn.execute(text('DELETE FROM lab_test_parameters WHERE "testId" = :i'), {"i": test_id})


def paginate_tests(conn: Connection, query: dict, config, tenant: str):
    return paginate(
        conn, query, config, select="t.*", source="lab_tests t",
        where=['t."tenantId" = :tenant'], params={"tenant": tenant})


def report_settings_row(conn: Connection, tenant: str) -> dict | None:
    return one(conn, 'SELECT * FROM lab_report_settings WHERE "tenantId" = :t LIMIT 1', t=tenant)


def update_report_settings(conn: Connection, settings_id, changed: dict) -> None:
    sets = ", ".join(f'"{k}" = :{k}' for k in changed)
    conn.execute(text(f'UPDATE lab_report_settings SET {sets}, "updatedAt" = now()'
                      " WHERE id = :_id"), {**changed, "_id": settings_id})


# -- results --

def delete_results_of_item(conn: Connection, item_id) -> None:
    conn.execute(text('DELETE FROM lab_result_entries WHERE "orderItemId" = :i'), {"i": item_id})


def delete_results_of_items(conn: Connection, ids: list) -> None:
    conn.execute(text('DELETE FROM lab_result_entries WHERE "orderItemId" ='
                      " ANY(CAST(:ids AS uuid[]))"), {"ids": ids})


# -- invoices --

def find_order_invoice(conn: Connection, tenant: str, order_id: str) -> dict | None:
    return one(conn, 'SELECT * FROM patient_invoices WHERE "tenantId" = :t AND'
                     ' "appointmentId" IS NULL AND notes LIKE :m AND "deletedAt" IS NULL'
                     " LIMIT 1", t=tenant, m=f"%[source:lab_order:{order_id}]%")


def invoice_items(conn: Connection, tenant: str, invoice_id) -> list[dict]:
    return rows(conn, 'SELECT * FROM patient_invoice_items WHERE "tenantId" = :t AND'
                      ' "invoiceId" = :i AND "deletedAt" IS NULL', t=tenant, i=invoice_id)


def delete_invoice_items(conn: Connection, ids: list) -> None:
    conn.execute(text("DELETE FROM patient_invoice_items WHERE id = ANY(CAST(:ids AS uuid[]))"),
                 {"ids": ids})


# -- outside labs --

def external_documents(conn: Connection, tenant: str, patient_id: str) -> list[dict]:
    return rows(
        conn, 'SELECT d.*, f."storagePath", f."mimeType" FROM patient_documents d LEFT JOIN'
              ' file_manager_files f ON f.id = d."fileId" AND f."deletedAt" IS NULL WHERE'
              ' d."tenantId" = :t AND d."patientId" = :p AND d."documentType" ='
              " 'EXTERNAL_LAB_REPORT' AND d.\"deletedAt\" IS NULL ORDER BY d.\"createdAt\" DESC",
        t=tenant, p=patient_id)


def save_extraction(conn: Connection, tenant: str, document_id: str, extraction: dict) -> None:
    conn.execute(text('UPDATE patient_documents SET "aiExtraction" = CAST(:x AS jsonb),'
                      ' "updatedAt" = now() WHERE id = :i AND "tenantId" = :t'),
                 {"x": json.dumps(extraction), "i": document_id, "t": tenant})


def mark_item_external(conn: Connection, item_id, lab, day, document_id) -> None:
    conn.execute(text(
        "UPDATE lab_order_items SET source = 'EXTERNAL', \"externalLabName\" = :lab,"
        ' "externalReportDate" = :day, "externalDocumentId" = :doc,'
        " status = 'Processing' WHERE id = :i"),
        {"lab": lab, "day": day, "doc": document_id, "i": item_id})


def link_document(conn: Connection, tenant: str, document_id, order_id: str, lab, day) -> None:
    conn.execute(text(
        'UPDATE patient_documents SET "labOrderId" = :o, "externalLabName" = :lab,'
        ' "reportDate" = :day, "updatedAt" = now() WHERE id = :i AND "tenantId" = :t'),
        {"o": order_id, "lab": lab, "day": day, "i": document_id, "t": tenant})


def describe_document(conn: Connection, document_id, order_id: str, lab, day) -> None:
    conn.execute(text(
        'UPDATE patient_documents SET "externalLabName" = :lab, "reportDate" = :day,'
        ' "labOrderId" = :o, "updatedAt" = now() WHERE id = :i'),
        {"lab": lab, "day": day, "o": order_id, "i": document_id})


def send_items_outside(conn: Connection, ids: list, lab) -> None:
    conn.execute(text(
        "UPDATE lab_order_items SET source = 'EXTERNAL', \"externalLabName\" = :lab,"
        ' "externalReportDate" = NULL, "externalDocumentId" = NULL'
        " WHERE id = ANY(CAST(:ids AS uuid[]))"), {"ids": ids, "lab": lab})


def revert_item(conn: Connection, item_id, status: str) -> None:
    conn.execute(text(
        "UPDATE lab_order_items SET source = 'IN_HOUSE', \"externalLabName\" = NULL,"
        ' "externalReportDate" = NULL, "externalDocumentId" = NULL, status = :s'
        " WHERE id = :i"), {"s": status, "i": item_id})


# -- report delivery --

def custom_template(conn: Connection, tenant: str, event: str, channel: str) -> dict | None:
    return one(conn, 'SELECT * FROM communication_templates WHERE "tenantId" = :t AND'
                     ' "eventId" = :e AND channel = :c AND language = \'en\' AND "isActive"'
                     ' AND "deletedAt" IS NULL LIMIT 1', t=tenant, e=event, c=channel)


def clinic_name(conn: Connection, tenant: str):
    return conn.execute(text("SELECT name FROM tenants WHERE id = :t"), {"t": tenant}).scalar()


def notify_patient(conn: Connection, order: dict, title: str, message: str) -> None:
    values = {"p": order["patientId"], "t": order["tenantId"], "e": order["id"],
              "title": title, "message": message}
    found = conn.execute(text(
        'SELECT id FROM patient_notifications WHERE "patientId" = :p AND "tenantId" = :t AND'
        ' "entityType" = \'patient_lab_report_ready\' AND "entityId" = :e AND "deletedAt" IS NULL'
        " LIMIT 1"), values).scalar()
    if found:
        conn.execute(text(
            "UPDATE patient_notifications SET title = :title, message = :message, type = 'info',"
            ' "actionLabel" = \'View report\', "actionUrl" = \'/records\', "updatedAt" = now()'
            " WHERE id = :id AND (title, message) IS DISTINCT FROM (:title, :message)"),
            {**values, "id": found})
    else:
        conn.execute(text(
            'INSERT INTO patient_notifications ("patientId", "tenantId", title, message, type,'
            ' "entityType", "entityId", "actionLabel", "actionUrl") VALUES (:p, :t, :title,'
            " :message, 'info', 'patient_lab_report_ready', :e, 'View report', '/records')"),
            values)


# -- AI --

def ai_feature_toggles(conn: Connection, tenant: str) -> dict | None:
    return one(conn, 'SELECT "featureToggles" FROM ai_reporting_settings WHERE "tenantId" ='
                     ' :t AND "deletedAt" IS NULL LIMIT 1', t=tenant)


def ai_provider_settings(conn: Connection) -> dict | None:
    return one(conn, "SELECT * FROM ai_provider_settings LIMIT 1")
