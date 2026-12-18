"""All SQL for IPD discharge. Receives an open connection; owns no transactions."""

from sqlalchemy.engine import Connection

from app.core import ipd_second as db
from app.modules.ipd_discharge.entity.ipd_discharge_entity import (
    ADDENDA_TABLE, AI_DRAFT_TABLE, ORDER_TABLE, SUMMARY_TABLE)


def collect_facts(conn: Connection, tenant_id: str, admission_id: str) -> dict:
    """The raw clearance figures of one admission (everything except the arithmetic)."""
    params = {"tenant": tenant_id, "admission": admission_id, "now": db.utc_now()}
    own = '"tenantId" = :tenant AND "admissionId" = :admission'
    live = f'{own} AND "deletedAt" IS NULL'

    def one(sql):
        return float(db.scalar(conn, sql, **params) or 0)

    def count(table, condition):
        return int(one(f"SELECT count(*) FROM {table} WHERE {condition}"))

    def paid(payer):
        return one('SELECT coalesce(sum(p.amount), 0) FROM ipd_payments p'
                   ' JOIN ipd_bills b ON b.id = p."billId" WHERE p."tenantId" = :tenant'
                   " AND p.\"admissionId\" = :admission AND b.status = 'Issued'"
                   f" AND p.payer = '{payer}'")

    def share(column):
        return one(f'SELECT coalesce(sum("{column}"), 0) FROM ipd_bills WHERE {live}'
                   " AND status = 'Issued'")

    summary = db.scalar(conn, f"SELECT status FROM ipd_discharge_summaries WHERE {live} LIMIT 1",
                        **params)
    return {
        "summaryStatus": summary if summary is not None else "None",
        "overdueDoses": count(
            "ipd_medication_administrations",
            f"{live} AND status = 'Pending' AND \"isPrn\" = false AND \"scheduledAt\" < :now"),
        "openLabOrders": count(
            "lab_orders",
            "\"admissionId\" = :admission AND status NOT IN ('Completed','Report Ready',"
            "'Report Sent','Delivered','Cancelled')"),
        "unacknowledgedAlerts": count(
            "ipd_nursing_notes",
            f"{live} AND priority = 'High' AND \"acknowledgedByUserId\" IS NULL"),
        "activeCarePlans": count("ipd_care_plans", f"{live} AND status = 'Active'"),
        "unbilledAmount": one('SELECT coalesce(sum(amount + "taxAmount"), 0) FROM ipd_charges'
                              f" WHERE {live} AND status = 'Posted'"),
        "patientShare": share("patientShare"),
        "patientPaid": paid("Patient"),
        "corporateShare": share("corporateShare"),
        "corporatePaid": paid("Corporate"),
        "depositHeld": one("SELECT coalesce(sum(CASE WHEN kind = 'Deposit' THEN amount ELSE"
                           f" -amount END), 0) FROM ipd_deposits WHERE {own}")
        - one("SELECT coalesce(sum(amount), 0) FROM ipd_payments"
              f" WHERE {own} AND method = 'Deposit'"),
        "surgeriesInProgress": count("ipd_ot_cases", f"{own} AND status = 'InProgress'"),
        "surgeriesScheduled": count("ipd_ot_cases", f"{own} AND status = 'Scheduled'"),
        "inRecovery": count("ipd_ot_recoveries", f"{live} AND status = 'InRecovery'"),
    }


def running_orders(conn: Connection, params: dict) -> list:
    return db.rows(conn, 'SELECT * FROM ipd_orders WHERE "tenantId" = :tenant AND'
                         ' "admissionId" = :admission AND status IN (\'Active\',\'Held\')'
                         ' AND "deletedAt" IS NULL', **params)


def save_order(conn: Connection, order: dict, changes: dict):
    return db.save(conn, ORDER_TABLE, order, changes)


def cancel_pending_doses(conn: Connection, order_ids: list) -> None:
    db.rows(conn, "UPDATE ipd_medication_administrations SET status = 'Cancelled',"
                  ' "updatedAt" = now() WHERE "orderId" = ANY(CAST(:ids AS uuid[]))'
                  " AND status = 'Pending' RETURNING id",
            ids=order_ids)


def close_related(conn: Connection, params: dict) -> tuple[int, int]:
    """Ends visits, care plans, scheduled surgeries, consults, diets and isolation; returns
    (visits ended, care plans closed)."""
    live = '"admissionId" = :admission AND "deletedAt" IS NULL'

    def changed(sql):
        return len(db.rows(conn, sql + " RETURNING id", **params))

    visits = changed('UPDATE ipd_doctor_visits SET "endedAt" = GREATEST(CAST(:at AS timestamp),'
                     f' "startedAt"), "updatedAt" = now() WHERE {live} AND "endedAt" IS NULL')
    plans = changed("UPDATE ipd_care_plans SET status = 'Resolved', \"resolvedByUserId\" = :user,"
                    " \"resolvedAt\" = :at, \"resolutionNote\" = 'Closed at discharge',"
                    f" \"updatedAt\" = now() WHERE {live} AND status = 'Active'")
    changed("UPDATE ipd_ot_cases SET status = 'Cancelled', \"cancelReason\" ="
            " 'Cancelled at discharge', \"cancelledByUserId\" = :user, \"updatedAt\" = now()"
            " WHERE \"admissionId\" = :admission AND status = 'Scheduled'")
    changed("UPDATE ipd_consult_requests SET status = 'Cancelled', \"responseNote\" ="
            " 'Withdrawn: the patient left the hospital', \"updatedAt\" = now()"
            f" WHERE {live} AND status IN ('Pending','Accepted')")
    changed("UPDATE ipd_diet_orders SET status = 'Stopped', \"endedByUserId\" = :user,"
            ' "endedAt" = GREATEST(CAST(:at AS timestamp), "orderedAt"), "endReason" ='
            " 'The patient left the hospital', \"updatedAt\" = now()"
            f" WHERE {live} AND status = 'Active'")
    changed('UPDATE ipd_isolation_precautions SET "endedByUserId" = :user,'
            ' "endedAt" = GREATEST(CAST(:at AS timestamp), "startedAt"), "endReason" ='
            " 'The patient left the hospital', \"updatedAt\" = now()"
            f' WHERE {live} AND "endedAt" IS NULL')
    return visits, plans


def summary_row(conn: Connection, tenant_id: str, admission_id: str):
    return db.row(conn, 'SELECT * FROM ipd_discharge_summaries WHERE "tenantId" = :tenant AND'
                        ' "admissionId" = :admission AND "deletedAt" IS NULL',
                  tenant=tenant_id, admission=admission_id)


def addenda(conn: Connection, tenant_id: str, summary_id) -> list:
    return db.rows(conn, 'SELECT * FROM ipd_discharge_addenda WHERE "tenantId" = :tenant AND'
                         ' "summaryId" = :id AND "deletedAt" IS NULL ORDER BY "createdAt"',
                   tenant=tenant_id, id=summary_id)


def running_order_count(conn: Connection, tenant_id: str, admission_id):
    return db.scalar(conn, 'SELECT count(*) FROM ipd_orders WHERE "tenantId" = :tenant AND'
                           ' "admissionId" = :admission AND status IN (\'Active\',\'Held\')'
                           ' AND "deletedAt" IS NULL',
                     tenant=tenant_id, admission=admission_id)


def signed_notes(conn: Connection, tenant_id: str, admission_id: str) -> list:
    return db.rows(conn, 'SELECT "signedAt", "createdAt", "noteType", assessment, plan FROM'
                         ' ipd_clinical_notes WHERE "tenantId" = :tenant AND "admissionId" ='
                         ' :admission AND status = \'Signed\' AND "isPrivate" = false'
                         ' AND "deletedAt" IS NULL', tenant=tenant_id, admission=admission_id)


def running_medicines(conn: Connection, tenant_id: str, admission_id) -> list:
    return db.rows(
        conn,
        'SELECT m."medicineName" AS name, m."doseAmount", m."doseUnit", m.route, m.frequency,'
        ' m."durationDays", m."isPrn", m."prnIndication", m.instructions FROM ipd_orders o'
        ' JOIN ipd_order_medications m ON m."orderId" = o.id WHERE o."tenantId" = :tenant'
        ' AND o."admissionId" = :admission AND o.status IN (\'Active\',\'Held\')'
        ' AND o."deletedAt" IS NULL ORDER BY o."orderedAt"',
        tenant=tenant_id, admission=admission_id)


def lock_ai_draft(conn: Connection, draft_id: str, tenant_id: str, admission_id: str):
    return db.row(conn, 'SELECT * FROM ipd_ai_drafts WHERE id = :id AND "tenantId" = :tenant'
                        ' AND "admissionId" = :admission AND "deletedAt" IS NULL FOR UPDATE',
                  id=draft_id, tenant=tenant_id, admission=admission_id)


def save_ai_draft(conn: Connection, found: dict, changes: dict):
    return db.save(conn, AI_DRAFT_TABLE, found, changes)


def lock_admission(conn: Connection, admission_id: str) -> None:
    db.rows(conn, "SELECT id FROM ipd_admissions WHERE id = :id FOR UPDATE", id=admission_id)


def save_summary(conn: Connection, summary: dict, changes: dict):
    return db.save(conn, SUMMARY_TABLE, summary, changes)


def insert_summary(conn: Connection, values: dict):
    return db.insert(conn, SUMMARY_TABLE, values)


def insert_addendum(conn: Connection, values: dict):
    return db.insert(conn, ADDENDA_TABLE, values)


def certificate_detail(conn: Connection, admission_id, tenant_id: str):
    return db.row(
        conn,
        'SELECT pt."fullName" AS patient, pt."patientNumber" AS patient_number,'
        ' w.name AS ward, hb."bedNumber" AS bed, b."billNumber" AS bill_number,'
        ' (SELECT coalesce(sum("netAmount"), 0) FROM ipd_bills WHERE "admissionId" = a.id'
        " AND status = 'Issued' AND \"deletedAt\" IS NULL) AS billed,"
        ' (SELECT coalesce(sum(amount), 0) FROM ipd_payments WHERE "admissionId" = a.id'
        ' AND "deletedAt" IS NULL) AS paid'
        ' FROM ipd_admissions a JOIN patients pt ON pt.id = a."patientId"'
        ' LEFT JOIN hospital_beds hb ON hb.id = a."bedId"'
        ' LEFT JOIN procedure_rooms pr ON pr.id = hb."roomId"'
        ' LEFT JOIN hospital_wards w ON w.id = pr."wardId"'
        ' LEFT JOIN LATERAL (SELECT "billNumber" FROM ipd_bills WHERE "admissionId" = a.id'
        " AND status = 'Issued' AND \"deletedAt\" IS NULL ORDER BY \"issuedAt\" DESC LIMIT 1)"
        ' b ON true WHERE a.id = :id AND a."tenantId" = :tenant',
        id=admission_id, tenant=tenant_id)
