"""All SQL for the recovery room. Receives an open connection; owns no transactions."""

from app.core import ipd_second as db


def find_row(conn, tenant_id: str, table: str, record_id: str, lock: bool = False):
    return db.row(conn, f'SELECT * FROM {table} WHERE id = :i AND "tenantId" = :t AND'
                        f' "deletedAt" IS NULL{" FOR UPDATE" if lock else ""}',
                  i=record_id, t=tenant_id)


def admission_status(conn, admission_id: str):
    return db.scalar(conn, 'SELECT status FROM ipd_admissions WHERE id = :i AND "deletedAt" IS'
                           " NULL", i=admission_id)


def observations_of(conn, recovery_ids: list) -> list:
    return db.rows(
        conn, 'SELECT * FROM ipd_ot_recovery_observations WHERE "recoveryId" ='
              ' ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL ORDER BY "recordedAt",'
              ' "createdAt"', ids=recovery_ids)


def case_procedures(conn, case_ids: list) -> list:
    return db.rows(
        conn, 'SELECT id, "procedureName" FROM ipd_ot_cases WHERE id = ANY(CAST(:ids AS uuid[]))'
              ' AND "deletedAt" IS NULL', ids=case_ids)


def admission_summaries(conn, admission_ids: list) -> list:
    return db.rows(
        conn, 'SELECT a.id, a."admissionNumber", p."fullName", p."patientNumber" FROM'
              ' ipd_admissions a LEFT JOIN patients p ON p.id = a."patientId" AND p."deletedAt"'
              ' IS NULL WHERE a.id = ANY(CAST(:ids AS uuid[])) AND a."deletedAt" IS NULL',
        ids=admission_ids)


def recovery_of_case(conn, tenant_id: str, case_id) -> list:
    return db.rows(conn, 'SELECT * FROM ipd_ot_recoveries WHERE "tenantId" = :t AND'
                         ' "caseId" = :c AND "deletedAt" IS NULL LIMIT 1',
                   t=tenant_id, c=case_id)


def recoveries_on_board(conn, tenant_id: str, branches: list, status: str, order: str,
                        limit: int) -> list:
    return db.rows(conn, 'SELECT * FROM ipd_ot_recoveries WHERE "tenantId" = :t AND'
                         ' "branchId" = ANY(CAST(:b AS uuid[])) AND status = :s AND'
                         f' "deletedAt" IS NULL ORDER BY {order} LIMIT :n',
                   t=tenant_id, b=branches, s=status, n=limit)


def count_for_case(conn, case_id):
    return db.scalar(conn, 'SELECT count(*) FROM ipd_ot_recoveries WHERE "caseId" ='
                           ' :c AND "deletedAt" IS NULL', c=case_id)


def insert_recovery(conn, values: dict):
    return db.insert(conn, "ipd_ot_recoveries", values)


def insert_observation(conn, values: dict):
    return db.insert(conn, "ipd_ot_recovery_observations", values)


def latest_observation(conn, recovery_id):
    return db.row(conn, 'SELECT "recordedAt", "aldreteScore" FROM'
                        ' ipd_ot_recovery_observations WHERE "recoveryId" = :r AND'
                        ' "deletedAt" IS NULL ORDER BY "recordedAt" DESC, "createdAt" DESC'
                        " LIMIT 1", r=recovery_id)


def mark_discharged(conn, recovery_id, *, at, by, destination, score, why, note) -> None:
    db.rows(conn, "UPDATE ipd_ot_recoveries SET status = 'Discharged', \"dischargedAt\" ="
                  ' :at, "dischargedByUserId" = :by, destination = :to, "dischargeAldrete" ='
                  ' :score, "overrideReason" = :why, "handoverNote" = :note, "updatedAt" ='
                  " now() WHERE id = :i RETURNING id",
            at=at, by=by, to=destination, score=score, why=why, note=note, i=recovery_id)
