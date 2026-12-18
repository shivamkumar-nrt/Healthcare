"""All SQL for the in-patient pharmacy (issue queue, ward issues, batch candidates)."""

from app.core import ipd_second as db
from app.modules.ipd_pharmacy.entity.ipd_pharmacy_entity import ISSUES_TABLE


def locations(conn, tenant: str, scope: str, params: dict) -> list[dict]:
    return db.rows(conn, 'SELECT id, name, code FROM pharmacy_locations WHERE "tenantId" = :t'
                         f' AND "isActive" AND "deletedAt" IS NULL{scope}'
                         ' ORDER BY name LIMIT 100', **params)


def queue_orders(conn, scope: str, params: dict) -> list[dict]:
    return db.rows(
        conn, 'SELECT o.id, o."admissionId", o."orderedAt" FROM ipd_orders o'
              ' JOIN ipd_admissions a ON a.id = o."admissionId" AND a."deletedAt" IS NULL'
              ' WHERE o."tenantId" = :t AND o."orderType" = \'Medication\''
              " AND o.status = 'Active' AND a.status = 'Active'"
              f' AND o."deletedAt" IS NULL{scope} ORDER BY o."orderedAt" DESC LIMIT 500',
        **params)


def order_medications(conn, tenant: str, ids: list[str]) -> list[dict]:
    return db.rows(
        conn, 'SELECT m.*, p."isNarcotic", p.schedule FROM ipd_order_medications m'
              ' LEFT JOIN pharmacy_medicines p ON p.id = m."medicineId"'
              ' AND p."tenantId" = :t AND p."deletedAt" IS NULL'
              ' WHERE m."tenantId" = :t AND m."orderId" = ANY(CAST(:ids AS uuid[]))'
              ' AND m."deletedAt" IS NULL', t=tenant, ids=ids)


def queue_admissions(conn, tenant: str, ids: list[str]) -> list[dict]:
    return db.rows(
        conn, 'SELECT a.id, p."fullName", p."patientNumber", b."bedNumber", w.name AS ward'
              ' FROM ipd_admissions a JOIN patients p ON p.id = a."patientId"'
              ' JOIN hospital_beds b ON b.id = a."bedId"'
              ' LEFT JOIN procedure_rooms r ON r.id = b."roomId" AND r."deletedAt" IS NULL'
              ' LEFT JOIN hospital_wards w ON w.id = r."wardId" AND w."deletedAt" IS NULL'
              ' WHERE a."tenantId" = :t AND a.id = ANY(CAST(:ids AS uuid[]))'
              ' AND a."deletedAt" IS NULL', t=tenant, ids=ids)


def issued_totals(conn, tenant: str, ids: list[str]) -> list[dict]:
    return db.rows(
        conn, 'SELECT "orderId", sum(qty) AS qty, max("issuedAt") AS last FROM ipd_ward_issues'
              ' WHERE "tenantId" = :t AND "orderId" = ANY(CAST(:ids AS uuid[]))'
              " AND status = 'Issued' AND \"deletedAt\" IS NULL GROUP BY \"orderId\"",
        t=tenant, ids=ids)


def doses_given(conn, tenant: str, ids: list[str]) -> list[dict]:
    return db.rows(
        conn, 'SELECT "orderId", count(*) AS n FROM ipd_medication_administrations'
              ' WHERE "tenantId" = :t AND "orderId" = ANY(CAST(:ids AS uuid[]))'
              " AND status = 'Administered' AND \"deletedAt\" IS NULL GROUP BY \"orderId\"",
        t=tenant, ids=ids)


def issues_for_admission(conn, tenant: str, admission_id: str) -> list[dict]:
    return db.rows(conn, 'SELECT * FROM ipd_ward_issues WHERE "tenantId" = :t'
                         ' AND "admissionId" = :a AND "deletedAt" IS NULL'
                         ' ORDER BY "issuedAt" DESC LIMIT 500', t=tenant, a=admission_id)


def charge_amounts(conn, tenant: str, ids: list[str]) -> list[dict]:
    return db.rows(
        conn, 'SELECT id, amount, "taxAmount" FROM ipd_charges WHERE "tenantId" = :t'
              ' AND id = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
        t=tenant, ids=ids)


def admission_visible(conn, admission_id, tenant: str, scope: str, params: dict):
    return db.row(conn, 'SELECT id FROM ipd_admissions WHERE id = :id AND "tenantId" = :t'
                        f' AND "deletedAt" IS NULL{scope}', **params)


def find_by_id(conn, table: str, tenant: str, row_id) -> dict | None:
    return db.row(conn, f'SELECT * FROM {table} WHERE id = :id AND "tenantId" = :t'
                        ' AND "deletedAt" IS NULL', id=row_id, t=tenant)


def medicine_batches(conn, tenant: str, medicine_id) -> list[dict]:
    return db.rows(conn, 'SELECT * FROM pharmacy_medicine_batches WHERE "tenantId" = :t'
                         ' AND "medicineId" = :m AND "deletedAt" IS NULL',
                   t=tenant, m=medicine_id)


def reserved_quantities(conn, tenant: str, ids: list[str]) -> list[dict]:
    return db.rows(
        conn, 'SELECT i."batchId", COALESCE(SUM(i.qty), 0) AS qty'
              ' FROM pharmacy_stock_reservation_items i JOIN pharmacy_stock_reservations r'
              ' ON r.id = i."reservationId" WHERE i."tenantId" = :t AND i."deletedAt" IS NULL'
              ' AND i."batchId" = ANY(CAST(:ids AS uuid[]))'
              " AND r.status::text IN ('Held', 'Paid') GROUP BY i.\"batchId\"", t=tenant, ids=ids)


def final_bills_issued(conn, admission_id):
    return db.scalar(conn, 'SELECT count(*) FROM ipd_bills WHERE "admissionId" = :a'
                           " AND \"billType\" = 'Final' AND status = 'Issued'"
                           ' AND "deletedAt" IS NULL', a=admission_id)


def order_medication(conn, order_id: str) -> dict | None:
    return db.row(conn, 'SELECT * FROM ipd_order_medications WHERE "orderId" = :o'
                        ' AND "deletedAt" IS NULL', o=order_id)


def insert_issue(conn, values: dict):
    return db.insert(conn, ISSUES_TABLE, values)


def void_issue(conn, issue_id: str, user_id, at, reason: str) -> None:
    db.scalar(conn, "UPDATE ipd_ward_issues SET status = 'Voided', \"voidedByUserId\" = :u,"
                    ' "voidedAt" = :at, "voidReason" = :why, "updatedAt" = now()'
                    " WHERE id = :id RETURNING id",
              u=user_id, at=at, why=reason, id=issue_id)
