"""All SQL for infection control (isolation precautions, HAI cases, surveillance reports)."""

from app.core import ipd_second as db
from app.modules.ipd_infection.entity.ipd_infection_entity import CASES_TABLE, ISOLATION_TABLE


def active_precautions(conn, tenant: str, admission_ids: list[str]) -> list[dict]:
    return db.rows(conn, 'SELECT "admissionId", precaution FROM ipd_isolation_precautions'
                         ' WHERE "tenantId" = :t AND "admissionId" = ANY(CAST(:ids AS'
                         ' uuid[])) AND "endedAt" IS NULL AND "deletedAt" IS NULL ORDER BY precaution',
                   t=tenant, ids=admission_ids)


def patient_names(conn, ids: list[str]) -> list[dict]:
    return db.rows(
        conn, 'SELECT id, "fullName" FROM patients WHERE id = ANY(CAST(:ids AS uuid[]))',
        ids=ids)


def precautions_for_admission(conn, tenant: str, admission_id) -> list[dict]:
    return db.rows(conn, 'SELECT * FROM ipd_isolation_precautions WHERE "tenantId" ='
                         ' :t AND "admissionId" = :a AND "deletedAt" IS NULL ORDER BY'
                         ' "startedAt" DESC', t=tenant, a=admission_id)


def cases_for_admission(conn, tenant: str, admission_id) -> list[dict]:
    return db.rows(conn, 'SELECT * FROM ipd_infection_cases WHERE "tenantId" = :t AND'
                         ' "admissionId" = :a AND "deletedAt" IS NULL ORDER BY "onsetDate" DESC,'
                         ' "reportedAt" DESC', t=tenant, a=admission_id)


def lock_admission(conn, admission_id) -> None:
    db.rows(conn, "SELECT id FROM ipd_admissions WHERE id = :i FOR UPDATE", i=admission_id)


def admission_status(conn, admission_id):
    return db.scalar(conn, 'SELECT status FROM ipd_admissions WHERE id = :i AND'
                           ' "deletedAt" IS NULL', i=admission_id)


def open_precaution(conn, tenant: str, admission_id, precaution: str):
    return db.row(conn, 'SELECT 1 AS found FROM ipd_isolation_precautions WHERE "tenantId" = :t'
                        ' AND "admissionId" = :a AND precaution = :p AND "endedAt" IS NULL AND'
                        ' "deletedAt" IS NULL LIMIT 1', t=tenant, a=admission_id, p=precaution)


def insert_precaution(conn, values: dict):
    return db.insert(conn, ISOLATION_TABLE, values)


def precaution_by_id(conn, record_id):
    return db.row(conn, "SELECT * FROM ipd_isolation_precautions WHERE id = :i", i=record_id)


def owned(conn, tenant: str, table: str, record_id: str, lock: str = "") -> dict | None:
    return db.row(conn, f'SELECT * FROM {table} WHERE id = :i AND "tenantId" = :t AND'
                        f' "deletedAt" IS NULL{lock}',
                  i=record_id, t=tenant)


def end_precaution(conn, record_id: str, at, by, reason: str) -> dict:
    return db.row(conn, 'UPDATE ipd_isolation_precautions SET "endedAt" = :at,'
                        ' "endedByUserId" = :by, "endReason" = :reason, "updatedAt" = now() WHERE'
                        " id = :i RETURNING *", at=at, by=by, reason=reason, i=record_id)


def bed_stays(conn, tenant: str, admission_id) -> list[dict]:
    return db.rows(conn, 'SELECT s."wardId", COALESCE(w.name, s."wardName") AS "wardName",'
                         ' s."bedId", hb."bedNumber", s."allocatedAt", s."releasedAt" FROM'
                         " ipd_bed_stays s LEFT JOIN hospital_beds hb ON hb.id ="
                         ' s."bedId" LEFT JOIN hospital_wards w ON w.id = s."wardId" WHERE'
                         ' s."tenantId" = :t AND s."admissionId" = :a AND s."deletedAt" IS'
                         ' NULL ORDER BY s."allocatedAt"', t=tenant, a=admission_id)


def insert_case(conn, values: dict):
    return db.insert(conn, CASES_TABLE, values)


def case_by_id(conn, case_id):
    return db.row(conn, "SELECT * FROM ipd_infection_cases WHERE id = :i", i=case_id)


def review_case(conn, case_id: str, status: str, by, at, note) -> dict:
    return db.row(conn, "UPDATE ipd_infection_cases SET status = :s,"
                        ' "reviewedByUserId" = :by, "reviewedAt" = :at, "reviewNote" = :note,'
                        ' "updatedAt" = now() WHERE id = :i RETURNING *', s=status,
                  by=by, at=at, note=note, i=case_id)


def admission_number(conn, admission_id, tenant: str):
    return db.scalar(conn, 'SELECT "admissionNumber" FROM ipd_admissions WHERE id = :i AND'
                           ' "tenantId" = :t AND "deletedAt" IS NULL', i=admission_id, t=tenant)


def active_isolation_rows(conn, tenant: str, branches) -> list[dict]:
    return db.rows(conn, 'SELECT * FROM ipd_isolation_precautions WHERE "tenantId" = :t AND'
                         ' "branchId" = ANY(CAST(:b AS uuid[])) AND "endedAt" IS NULL AND'
                         ' "deletedAt" IS NULL ORDER BY "startedAt" DESC', t=tenant, b=branches)


def isolated_admissions(conn, tenant: str, ids: list[str]) -> list[dict]:
    return db.rows(
        conn, 'SELECT a.id, a."admissionNumber", a."patientId", hb."bedNumber", w.name AS'
              ' "wardName" FROM ipd_admissions a LEFT JOIN hospital_beds hb ON hb.id ='
              ' a."bedId" AND hb."tenantId" = a."tenantId" LEFT JOIN procedure_rooms r ON'
              ' r.id = hb."roomId" LEFT JOIN hospital_wards w ON w.id = r."wardId" WHERE'
              ' a."tenantId" = :t AND a.id = ANY(CAST(:ids AS uuid[])) AND a.status ='
              " 'Active' AND a.\"deletedAt\" IS NULL",
        t=tenant, ids=ids)


def patient_days(conn, frame: dict) -> list[dict]:
    return db.rows(
        conn, 'SELECT s."wardId", COALESCE(max(w.name), max(s."wardName")) AS "wardName",'
              ' sum(EXTRACT(EPOCH FROM (LEAST(COALESCE(s."releasedAt", now() AT TIME ZONE'
              " 'UTC'), CAST(:to AS timestamp)) - GREATEST(s.\"allocatedAt\", CAST(:from AS"
              " timestamp)))) / 86400.0) AS days FROM ipd_bed_stays s LEFT JOIN hospital_wards w"
              ' ON w.id = s."wardId" WHERE s."tenantId" = :t AND s."branchId" = ANY(CAST(:b AS'
              ' uuid[])) AND s."deletedAt" IS NULL AND s."allocatedAt" < CAST(:to AS timestamp)'
              " AND COALESCE(s.\"releasedAt\", now() AT TIME ZONE 'UTC') > CAST(:from AS"
              ' timestamp) GROUP BY s."wardId"',
        t=frame["tenant"], b=frame["branches"], **{"from": frame["start"], "to": frame["end"]})


def cases_in_window(conn, frame: dict, since, to) -> list[dict]:
    return db.rows(
        conn, 'SELECT * FROM ipd_infection_cases WHERE "tenantId" = :t AND "branchId" ='
              ' ANY(CAST(:b AS uuid[])) AND "onsetDate" >= :since AND "onsetDate" <= :to'
              ' AND "deletedAt" IS NULL ORDER BY "onsetDate" DESC, "reportedAt" DESC',
        t=frame["tenant"], b=frame["branches"], since=since, to=to)


def admissions_by_ids(conn, tenant: str, ids: list[str]) -> list[dict]:
    return db.rows(
        conn, 'SELECT id, "admissionNumber", "patientId" FROM ipd_admissions WHERE'
              ' "tenantId" = :t AND id = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
        t=tenant, ids=ids)


def antibiotic_doses(conn, frame: dict) -> list[dict]:
    return db.rows(
        conn, 'SELECT ma."admissionId", s."wardId", COALESCE(w.name, s."wardName") AS'
              ' "wardName", CAST(CAST((ma."administeredAt" AT TIME ZONE \'UTC\') AT TIME ZONE'
              ' :zone AS date) AS text) AS day, COALESCE(NULLIF(pm."genericName", \'\'),'
              ' ma."medicationName") AS "genericName", pm."therapeuticClass",'
              ' COALESCE(pm."isAntibiotic", false) AS "isAntibiotic", count(*) AS doses FROM'
              " ipd_medication_administrations ma LEFT JOIN pharmacy_medicines pm ON pm.id ="
              ' ma."medicineId" LEFT JOIN LATERAL (SELECT st."wardId", st."wardName" FROM'
              ' ipd_bed_stays st WHERE st."admissionId" = ma."admissionId" AND'
              ' st."deletedAt" IS NULL AND st."allocatedAt" <= ma."administeredAt" ORDER BY'
              ' st."allocatedAt" DESC LIMIT 1) s ON true LEFT JOIN hospital_wards w ON w.id ='
              ' s."wardId" WHERE ma."tenantId" = :t AND ma."branchId" = ANY(CAST(:b AS'
              ' uuid[])) AND ma."deletedAt" IS NULL AND ma.status = \'Administered\' AND'
              ' ma."administeredAt" >= :start AND ma."administeredAt" < :end GROUP BY 1, 2,'
              " 3, 4, 5, 6, 7",
        t=frame["tenant"], b=frame["branches"], zone=frame["zone"], start=frame["start"],
        end=frame["end"])
