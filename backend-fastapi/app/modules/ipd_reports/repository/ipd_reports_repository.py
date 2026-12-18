"""All SQL for IPD reports. Receives an open connection and the report's bound parameters."""

from app.core import ipd_second as db
from app.modules.ipd_reports.entity.ipd_reports_entity import (
    ADMITTED, ISSUED, MAR_FILTERS, OWN, PERIOD, RECEIVED, SCHEDULED, SIGNED, WARD_JOIN)


def _rows(conn, params: dict, sql: str, **extra) -> list[dict]:
    return db.rows(conn, sql, **{**params, **extra})


def name_sql(alias: str) -> str:
    return (f'NULLIF(TRIM(COALESCE({alias}."firstName", \'\') || \' \' ||'
            f' COALESCE({alias}."lastName", \'\')), \'\')')


# -- Census --

def census_wards(conn, params):
    return _rows(
        conn, params,
        "SELECT w.name AS ward, count(*) AS total,"
        " count(*) FILTER (WHERE hb.status = 'Occupied') AS occupied,"
        " count(*) FILTER (WHERE hb.status = 'Vacant') AS vacant FROM hospital_beds hb"
        ' JOIN procedure_rooms pr ON pr.id = hb."roomId" LEFT JOIN hospital_wards w ON'
        f' w.id = pr."wardId" WHERE {OWN.format("hb")} AND hb."isActive"'
        " GROUP BY w.name ORDER BY w.name")


def census_flow(conn, params):
    out = PERIOD.format('a."dischargedOn"')
    counts = ", ".join(
        f"count(*) FILTER (WHERE a.status = '{status}' AND {out}) AS {alias}"
        for status, alias in (("Discharged", "discharged"), ("LAMA", "lama"),
                              ("Transferred", "transferred"), ("Expired", "expired")))
    return _rows(
        conn, params,
        f'SELECT count(*) FILTER (WHERE {ADMITTED})'
        f' AS admissions, {counts}, avg(EXTRACT(EPOCH FROM (a."dischargedOn" - a."admittedOn"))'
        " / 86400.0) FILTER (WHERE a.status IN ('Discharged','LAMA','Transferred') AND"
        f' {out}) AS alos FROM ipd_admissions a WHERE {OWN.format("a")}')[0]


def census_current(conn, params):
    return _rows(
        conn, params, f'SELECT count(*) AS n FROM ipd_admissions a WHERE {OWN.format("a")}'
        " AND a.status = 'Active'")[0]["n"]


def census_daily(conn, params):
    out = PERIOD.format('a."dischargedOn"')

    def local_day(column):
        return (f"CAST(CAST((a.\"{column}\" AT TIME ZONE 'UTC') AT TIME ZONE :zone AS date)"
                " AS text)")

    return {r["day"]: r for r in _rows(
        conn, params,
        "SELECT d AS day, count(*) FILTER (WHERE kind = 'in') AS admissions,"
        " count(*) FILTER (WHERE kind = 'out') AS discharges FROM ("
        f"SELECT {local_day('admittedOn')} AS d, 'in' AS kind FROM ipd_admissions a WHERE"
        f' {OWN.format("a")} AND {ADMITTED}'
        f" UNION ALL SELECT {local_day('dischargedOn')}, 'out' FROM ipd_admissions a WHERE"
        f" {OWN.format('a')} AND a.status <> 'Active' AND {out}) x GROUP BY d")}


# -- Medication administration --

def mar_wards(conn, params, limit):
    in_period = f'{OWN.format("m")} AND {SCHEDULED}'
    columns = ", ".join(f'count(*) FILTER (WHERE {where}) AS "{key}"'
                        for key, where in MAR_FILTERS.items())
    return _rows(
        conn, params,
        f"SELECT w.name AS ward, {columns} FROM ipd_medication_administrations m"
        f' JOIN ipd_admissions a ON a.id = m."admissionId" {WARD_JOIN} WHERE {in_period}'
        " GROUP BY w.name ORDER BY w.name", limit=limit)


def mar_reasons(conn, params):
    in_period = f'{OWN.format("m")} AND {SCHEDULED}'
    return _rows(
        conn, params,
        'SELECT COALESCE(m."reasonCode", \'No reason recorded\') AS reason, count(*) AS n FROM'
        f' ipd_medication_administrations m WHERE {in_period} AND NOT m."isPrn" AND m.status IN'
        " ('Held','Refused','Omitted') GROUP BY 1 ORDER BY count(*) DESC")


# -- Doctor visits --

def visit_doctors(conn, params):
    in_period = PERIOD.format('v."startedAt"')
    return _rows(
        conn, params,
        f"SELECT COALESCE({name_sql('p')}, 'Doctor') AS doctor, v.n AS visits, v.patients,"
        ' v.minutes, COALESCE(n.signed, 0) AS signed FROM (SELECT "doctorId", count(*) AS n,'
        ' count(DISTINCT "admissionId") AS patients, avg(EXTRACT(EPOCH FROM ("endedAt" -'
        ' "startedAt")) / 60.0) FILTER (WHERE "endedAt" IS NOT NULL) AS minutes FROM'
        f' ipd_doctor_visits v WHERE {OWN.format("v")} AND {in_period} GROUP BY "doctorId") v'
        ' LEFT JOIN (SELECT "authorId", count(*) AS signed FROM ipd_clinical_notes c WHERE'
        f' {OWN.format("c")} AND status = \'Signed\' AND {SIGNED}'
        ' GROUP BY "authorId") n ON n."authorId" = v."doctorId" LEFT JOIN user_profiles p ON'
        ' p."userId" = v."doctorId" ORDER BY v.n DESC')


def visit_unseen(conn, params):
    return _rows(
        conn, params,
        'SELECT a.id, a."admissionNumber" AS number, pt."fullName" AS patient, w.name AS ward,'
        f' hb."bedNumber" AS bed, {name_sql("dp")} AS doctor, (SELECT max("startedAt") FROM'
        ' ipd_doctor_visits v WHERE v."admissionId" = a.id AND v."deletedAt" IS NULL) AS last'
        f' FROM ipd_admissions a JOIN patients pt ON pt.id = a."patientId" {WARD_JOIN} LEFT JOIN'
        f' user_profiles dp ON dp."userId" = a."doctorId" WHERE {OWN.format("a")} AND a.status ='
        " 'Active' AND NOT EXISTS (SELECT 1 FROM ipd_doctor_visits v WHERE v.\"admissionId\" ="
        ' a.id AND v."deletedAt" IS NULL AND v."startedAt" > (now() AT TIME ZONE \'UTC\') -'
        " INTERVAL '24 hours') ORDER BY a.\"admittedOn\" LIMIT 100")


def visit_daily(conn, params):
    in_period = PERIOD.format('v."startedAt"')
    return {r["day"]: r["n"] for r in _rows(
        conn, params,
        "SELECT CAST(CAST((v.\"startedAt\" AT TIME ZONE 'UTC') AT TIME ZONE :zone AS date) AS"
        f' text) AS day, count(*) AS n FROM ipd_doctor_visits v WHERE {OWN.format("v")} AND'
        f" {in_period} GROUP BY 1")}


# -- Financial --

SERVED = 'c."serviceDate" >= CAST(:from AS date) AND c."serviceDate" <= CAST(:to AS date)'
SUMS = 'sum(c.amount) AS amount, sum(c."taxAmount") AS tax, count(*) AS lines'
BY_TOTAL = 'ORDER BY sum(c.amount + c."taxAmount") DESC'


def charges_by_type(conn, params):
    return _rows(
        conn, params,
        f'SELECT c."chargeType" AS type, {SUMS} FROM ipd_charges c WHERE {OWN.format("c")} AND'
        f' {SERVED} GROUP BY c."chargeType" {BY_TOTAL}')


def deposits(conn, params):
    return _rows(
        conn, params,
        f'SELECT kind, method, sum(amount) AS total FROM ipd_deposits d WHERE {OWN.format("d")}'
        f' AND {RECEIVED} GROUP BY kind, method')


def payments_by_method(conn, params):
    return _rows(
        conn, params,
        f'SELECT method, sum(amount) AS total FROM ipd_payments p WHERE {OWN.format("p")} AND'
        f' {RECEIVED} GROUP BY method'
        " ORDER BY sum(amount) DESC")


def bills_issued(conn, params):
    return _rows(
        conn, params,
        'SELECT count(*) AS issued, COALESCE(sum("netAmount"), 0) AS net,'
        ' COALESCE(sum("discountAmount"), 0) AS discount FROM ipd_bills b WHERE'
        f' {OWN.format("b")} AND status = \'Issued\' AND'
        f' {ISSUED}')[0]


def outstanding_bills(conn, params):
    owed = 'b."netAmount" - COALESCE(pay.paid, 0)'
    return _rows(
        conn, params,
        'SELECT b.id, b."billNumber" AS bill, a."admissionNumber" AS number, pt."fullName" AS'
        ' patient, b."netAmount" AS net, COALESCE(pay.paid, 0) AS paid FROM ipd_bills b JOIN'
        ' ipd_admissions a ON a.id = b."admissionId" JOIN patients pt ON pt.id = b."patientId"'
        ' LEFT JOIN (SELECT "billId", sum(amount) AS paid FROM ipd_payments WHERE "deletedAt"'
        ' IS NULL GROUP BY "billId") pay ON pay."billId" = b.id WHERE'
        f" {OWN.format('b')} AND b.status = 'Issued' AND {owed} > 0.005 ORDER BY {owed} DESC"
        " LIMIT 25")


def revenue(conn, params, label: str, join: str):
    return _rows(
        conn, params,
        f'SELECT {label} AS label, {SUMS} FROM ipd_charges c JOIN ipd_admissions a ON a.id ='
        f' c."admissionId" AND a."deletedAt" IS NULL {join} WHERE {OWN.format("c")} AND'
        f" {SERVED} GROUP BY 1 {BY_TOTAL}")


# -- Readmissions and MLC --

def readmissions(conn, params, window):
    return _rows(
        conn, params,
        'SELECT a.id, a."admissionNumber" AS number, pt."fullName" AS patient,'
        ' pt."patientNumber" AS patient_number, a."admittedOn" AS admitted,'
        f' {name_sql("dp")} AS doctor, w.name AS ward, a."provisionalDiagnosis" AS diagnosis,'
        ' a."icdCode" AS icd, prev.id AS previous_id, prev."admissionNumber" AS'
        ' previous_number, prev."dischargedOn" AS previous_out, prev.status AS previous_status,'
        " prev.diagnosis AS previous_diagnosis,"
        ' EXTRACT(EPOCH FROM (a."admittedOn" - prev."dischargedOn")) / 86400.0 AS gap'
        ' FROM ipd_admissions a JOIN patients pt ON pt.id = a."patientId" LEFT JOIN'
        f' user_profiles dp ON dp."userId" = a."doctorId" {WARD_JOIN} JOIN LATERAL (SELECT p.id,'
        ' p."admissionNumber", p."dischargedOn", p.status, p."provisionalDiagnosis" AS'
        ' diagnosis FROM ipd_admissions p WHERE p."tenantId" = a."tenantId" AND p."patientId" ='
        ' a."patientId" AND p.id <> a.id AND p."deletedAt" IS NULL AND p."dischargedOn" IS NOT'
        ' NULL AND p."dischargedOn" <= a."admittedOn" AND p."dischargedOn" >= a."admittedOn" -'
        " CAST(:window || ' days' AS interval) ORDER BY p.\"dischargedOn\" DESC LIMIT 1) prev"
        f' ON true WHERE {OWN.format("a")} AND {ADMITTED} ORDER BY a."admittedOn" DESC',
        window=str(window))


def admissions_total(conn, params):
    return _rows(
        conn, params, f'SELECT count(*) AS n FROM ipd_admissions a WHERE {OWN.format("a")} AND'
        f" {ADMITTED}")[0]["n"]


def mlc_cases(conn, params):
    return _rows(
        conn, params,
        'SELECT a.id, a."admissionNumber" AS number, pt."fullName" AS patient,'
        ' pt."patientNumber" AS patient_number, pt.gender, a."admittedOn" AS admitted,'
        f' a."dischargedOn" AS discharged, a.status, {name_sql("dp")} AS doctor, w.name AS ward,'
        ' hb."bedNumber" AS bed, a."provisionalDiagnosis" AS diagnosis, a."icdCode" AS icd,'
        ' a."mlcNumber" AS mlc, a."mlcPoliceStation" AS station, a."mlcInformedOn" AS informed,'
        ' a."mlcOfficerName" AS officer FROM ipd_admissions a JOIN patients pt ON pt.id ='
        f' a."patientId" LEFT JOIN user_profiles dp ON dp."userId" = a."doctorId" {WARD_JOIN}'
        f' WHERE {OWN.format("a")} AND a."isMlc" AND {ADMITTED}'
        ' ORDER BY a."admittedOn"')
