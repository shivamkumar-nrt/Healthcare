"""All SQL for the public directory. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.public_directory.entity.public_directory_entity import (
    DOCTOR_FROM, DOCTOR_SELECT, DOCTOR_WHERE, consent_exists, doctor_cond, eligible_tenant,
    public_branch_cond,
)


def doctor_row(row) -> dict:
    return {"id": row["id"], "tenantId": row["tenantId"],
            "tenant": {"id": row["tenantId"], "name": row["tenant_name"],
                       "slug": row["tenant_slug"]},
            "profile": row["profile"], "branchRef": row["branch_ref"],
            "departmentRef": row["dept_name"]}


def doctors(conn, extra: str, params: dict, tail: str = "") -> list[dict]:
    rows = conn.execute(text(DOCTOR_SELECT + DOCTOR_FROM + DOCTOR_WHERE + extra + tail),
                        params).mappings().all()
    return [doctor_row(row) for row in rows]


def _json_rows(conn, sql: str, params: dict) -> list[dict]:
    return [row["j"] for row in conn.execute(text(sql), params).mappings()]


# ── Shared lookups ──────────────────────────────────────────────────────────

def brandings(conn, tenant_ids: list[str]) -> list[dict]:
    return _json_rows(conn, 'SELECT to_jsonb(b) AS j FROM branding_settings b'
                            ' WHERE b."tenantId" = ANY(CAST(:ids AS uuid[]))'
                            ' AND b."deletedAt" IS NULL', {"ids": tenant_ids})


def public_branches(conn, tenant_ids: list[str]) -> list[dict]:
    return _json_rows(
        conn, 'SELECT to_jsonb(db) AS j FROM branches db'
              ' WHERE db."tenantId" = ANY(CAST(:ids AS uuid[]))'
              f' AND {public_branch_cond("db")} AND db."deletedAt" IS NULL'
              ' ORDER BY db."isPrimary" DESC, db.name ASC', {"ids": tenant_ids})


def clinical_departments(conn, tenant_ids: list[str]) -> list[dict]:
    return _json_rows(
        conn, 'SELECT to_jsonb(d) AS j FROM departments d'
              ' WHERE d."tenantId" = ANY(CAST(:ids AS uuid[])) AND d."isActive" = true'
              " AND d.type = 'Clinical' AND d.\"deletedAt\" IS NULL ORDER BY d.name ASC",
        {"ids": tenant_ids})


def granted_consents(conn, user_ids: list[str]):
    return conn.execute(text(
        'SELECT "userId"::text AS "userId", "consentKey" FROM staff_publish_consents'
        ' WHERE "userId" = ANY(CAST(:ids AS uuid[])) AND "isGranted" = true'
        ' AND "deletedAt" IS NULL'), {"ids": user_ids}).mappings()


def schedules_of(conn, doctor_ids: list[str]) -> list[dict]:
    return [dict(row) for row in conn.execute(text(
        'SELECT s.id::text AS id, s."doctorId"::text AS "doctorId", s."tenantId"::text AS'
        ' "tenantId", s."branchId"::text AS "branchId" FROM schedules s'
        ' WHERE s."doctorId" = ANY(CAST(:ids AS uuid[])) AND s."isArchived" = false'
        ' AND s."deletedAt" IS NULL'), {"ids": doctor_ids}).mappings()]


def active_sessions(conn, schedule_ids: list[str]):
    return conn.execute(text(
        'SELECT ss."scheduleId"::text AS "scheduleId", ss.day, ss."startTime", ss."endTime",'
        ' ss.type FROM schedule_sessions ss WHERE ss."scheduleId" = ANY(CAST(:ids AS uuid[]))'
        " AND ss.status = 'active' AND ss.\"deletedAt\" IS NULL"),
        {"ids": schedule_ids}).mappings().all()


def branches_by_ids(conn, branch_ids: list) -> list[dict]:
    return _json_rows(
        conn, 'SELECT to_jsonb(b) AS j FROM branches b WHERE b.id = ANY(CAST(:ids AS uuid[]))'
              ' AND b."deletedAt" IS NULL', {"ids": branch_ids})


# ── Hospitals ───────────────────────────────────────────────────────────────

def _tenant_doctor_exists(condition: str) -> str:
    return ('EXISTS (SELECT 1 FROM users du JOIN user_profiles dp ON dp."userId" = du.id'
            ' AND dp."deletedAt" IS NULL LEFT JOIN roles dr ON dr.id = du."roleId"'
            ' AND dr."deletedAt" IS NULL WHERE du."tenantId" = t.id'
            f' AND {doctor_cond("du", "dp", "dr")} AND {condition} AND du."deletedAt" IS NULL)')


def _tenant_branch_exists(condition: str) -> str:
    return ('EXISTS (SELECT 1 FROM branches db WHERE db."tenantId" = t.id'
            f' AND {public_branch_cond("db")} AND {condition} AND db."deletedAt" IS NULL)')


def page_hospitals(conn: Connection, query: dict, search_pattern, page: int, limit: int):
    """(total, rows) of eligible hospitals matching the filters, one page of them."""
    params: dict = {}
    where = [eligible_tenant("t")]
    if query.get("search"):
        params["search"] = search_pattern
        where.append("(" + " OR ".join((
            "t.name ILIKE :search", 'bs."appName" ILIKE :search', "bs.tagline ILIKE :search",
            _tenant_doctor_exists("(dp.specialization ILIKE :search OR CONCAT_WS(' ',"
                                  ' dp."firstName", dp."lastName") ILIKE :search)'),
            _tenant_branch_exists("db.city ILIKE :search"))) + ")")
    if query.get("specialty"):
        params["specialty"] = query["specialty"]
        where.append("(" + _tenant_doctor_exists("LOWER(TRIM(dp.specialization))"
                                                 " = LOWER(:specialty)")
                     + ' OR EXISTS (SELECT 1 FROM departments dd WHERE dd."tenantId" = t.id'
                       ' AND dd."isActive" = true AND LOWER(TRIM(dd.name)) = LOWER(:specialty)'
                       ' AND dd."deletedAt" IS NULL))')
    if query.get("city"):
        params["city"] = query["city"]
        where.append(_tenant_branch_exists("LOWER(TRIM(db.city)) = LOWER(:city)"))
    sort = query.get("sortBy")
    order = ('t."createdAt" DESC' if sort == "newest" else
             f'dir_sort_name {"DESC" if sort == "name_desc" else "ASC"}') + ", t.id ASC"
    base = (' FROM tenants t LEFT JOIN branding_settings bs ON bs."tenantId" = t.id'
            ' AND bs."deletedAt" IS NULL WHERE ' + " AND ".join(where))
    total = conn.execute(text("SELECT COUNT(DISTINCT t.id)" + base), params).scalar_one()
    rows = conn.execute(text(
        'SELECT t.id::text AS id, t.name, t.slug, LOWER(COALESCE(bs."appName", t.name))'
        f" AS dir_sort_name{base} ORDER BY {order} LIMIT :limit OFFSET :offset"),
        {**params, "limit": limit, "offset": (page - 1) * limit}).mappings().all()
    return total, rows


def find_eligible_tenant(conn, slug: str):
    return conn.execute(text(
        f'SELECT t.id::text AS id, t.name, t.slug FROM tenants t WHERE LOWER(t.slug) = LOWER(:slug)'
        f' AND {eligible_tenant("t")}'), {"slug": slug}).mappings().first()


def landing_sections(conn, tenant_id: str) -> list[dict]:
    return _json_rows(conn, 'SELECT to_jsonb(c) AS j FROM cms_landing_sections c'
                            ' WHERE c."tenantId" = CAST(:t AS uuid) AND c.enabled = true'
                            ' AND c."deletedAt" IS NULL', {"t": tenant_id})


# ── Doctors ─────────────────────────────────────────────────────────────────

def page_doctors(conn: Connection, query: dict, search_pattern, page: int, limit: int):
    """(total, rows) of directory doctors matching the filters, one page of them."""
    params: dict = {}
    extra = ""
    if query.get("search"):
        params["search"] = search_pattern
        extra += (
            " AND (CONCAT_WS(' ', p.\"firstName\", p.\"lastName\") ILIKE :search"
            ' OR p.specialization ILIKE :search OR p.qualification ILIKE :search'
            ' OR dr.name ILIKE :search OR t.name ILIKE :search OR bs."appName" ILIKE :search'
            " OR (array_to_string(p.\"conditionsTreated\", ' ') ILIKE :search AND "
            + consent_exists("conditions_treated") + "))")
    if query.get("specialty"):
        params["specialty"] = query["specialty"]
        extra += (" AND (LOWER(TRIM(p.specialization)) = LOWER(:specialty)"
                  " OR LOWER(TRIM(dr.name)) = LOWER(:specialty))")
    if query.get("city"):
        params["city"] = query["city"]
        extra += (
            " AND (LOWER(TRIM(br.city)) = LOWER(:city) OR EXISTS (SELECT 1 FROM schedules ds"
            ' JOIN branches dsb ON dsb.id = ds."branchId" AND dsb."deletedAt" IS NULL'
            ' JOIN schedule_sessions dss ON dss."scheduleId" = ds.id'
            " AND dss.status = 'active' AND dss.\"deletedAt\" IS NULL"
            ' WHERE ds."doctorId" = u.id AND ds."tenantId" = u."tenantId"'
            ' AND ds."isArchived" = false AND ' + public_branch_cond("dsb")
            + " AND LOWER(TRIM(dsb.city)) = LOWER(:city) AND ds.\"deletedAt\" IS NULL)"
            # A doctor with no branch practises wherever the hospital does.
            " OR (br.id IS NULL AND " + _tenant_branch_exists("LOWER(TRIM(db.city)) = LOWER(:city)")
            + "))")
    if query.get("hospital"):
        params["hospital"] = query["hospital"]
        extra += " AND LOWER(t.slug) = LOWER(:hospital)"
    if query.get("teleconsultation"):
        extra += ' AND p."teleconsultationEnabled" = true'
    if query.get("acceptingNewPatients"):
        extra += ' AND p."acceptingNewPatients" IS DISTINCT FROM false'
    # Gender and languages filter only where the doctor published them.
    if query.get("gender"):
        params["gender"] = query["gender"]
        extra += " AND LOWER(TRIM(p.gender)) = :gender AND " + consent_exists("gender")
    if query.get("language"):
        params["language"] = query["language"]
        extra += (' AND EXISTS (SELECT 1 FROM unnest(p."consultationLanguages") AS dir_lang'
                  " WHERE LOWER(TRIM(dir_lang)) = LOWER(:language)) AND "
                  + consent_exists("languages"))
    if query.get("minFee") is not None:
        params["min_fee"] = query["minFee"]
        extra += ' AND p."consultationFee" >= :min_fee'
    if query.get("maxFee") is not None:
        params["max_fee"] = query["maxFee"]
        extra += ' AND p."consultationFee" <= :max_fee'
    sort = query.get("sortBy")
    select = DOCTOR_SELECT
    if sort == "experience":
        select += (", CAST(NULLIF(SUBSTRING(p.experience FROM '[0-9]+'), '') AS integer)"
                   " AS dir_sort_experience")
        order = "dir_sort_experience DESC NULLS LAST"
    elif sort == "fee_low":
        order = 'p."consultationFee" ASC NULLS LAST'
    elif sort == "fee_high":
        order = 'p."consultationFee" DESC NULLS LAST'
    else:
        order = 'p."firstName" ASC'
    total = conn.execute(text("SELECT COUNT(DISTINCT u.id)" + DOCTOR_FROM + DOCTOR_WHERE + extra),
                         params).scalar_one()
    rows = conn.execute(text(
        select + DOCTOR_FROM + DOCTOR_WHERE + extra
        + f' ORDER BY {order}, p."lastName" ASC, u.id ASC LIMIT :limit OFFSET :offset'),
        {**params, "limit": limit, "offset": (page - 1) * limit}).mappings().all()
    return total, [doctor_row(row) for row in rows]


def council_registrations(conn, user_id: str, tenant_id: str):
    return conn.execute(text(
        'SELECT "councilName", "registrationNumber" FROM staff_council_registrations'
        ' WHERE "userId" = CAST(:u AS uuid) AND "tenantId" = CAST(:t AS uuid)'
        " AND kind = 'medical' AND \"deletedAt\" IS NULL"),
        {"u": user_id, "t": tenant_id}).mappings().all()


def other_profile_candidates(conn, own_tenant: str, verified: str, numbers: list[str],
                             tail: str) -> list[dict]:
    return doctors(
        conn,
        ' AND u."tenantId" <> CAST(:own AS uuid) AND p."onboardingStatus" = :verified'
        ' AND u.id IN (SELECT cr."userId" FROM staff_council_registrations cr'
        " WHERE cr.kind = 'medical' AND cr.\"deletedAt\" IS NULL AND regexp_replace("
        "LOWER(cr.\"registrationNumber\"), '[^a-z0-9]', '', 'g') = ANY(CAST(:numbers AS text[])))",
        {"own": own_tenant, "verified": verified, "numbers": numbers}, tail)


def registrations_of(conn, user_ids: list[str]):
    return conn.execute(text(
        'SELECT "userId"::text AS "userId", "tenantId"::text AS "tenantId", "councilName",'
        ' "registrationNumber" FROM staff_council_registrations'
        ' WHERE "userId" = ANY(CAST(:ids AS uuid[])) AND kind = \'medical\''
        ' AND "deletedAt" IS NULL'), {"ids": user_ids}).mappings().all()


# ── Filters ─────────────────────────────────────────────────────────────────

def specialty_facets(conn):
    return conn.execute(text(
        'SELECT MIN(TRIM(p.specialization)) AS name, COUNT(DISTINCT u.id) AS count'
        + DOCTOR_FROM + DOCTOR_WHERE + " AND COALESCE(TRIM(p.specialization), '') <> ''"
        " GROUP BY LOWER(TRIM(p.specialization))")).mappings().all()


def city_facets(conn):
    return conn.execute(text(
        'SELECT MIN(TRIM(db.city)) AS name, COUNT(DISTINCT db."tenantId") AS count'
        ' FROM branches db JOIN tenants t ON t.id = db."tenantId" AND t."deletedAt" IS NULL'
        f' WHERE {eligible_tenant("t")} AND {public_branch_cond("db")}'
        " AND COALESCE(TRIM(db.city), '') <> '' AND db.\"deletedAt\" IS NULL"
        " GROUP BY LOWER(TRIM(db.city))")).mappings().all()


def language_facets(conn):
    return conn.execute(text(
        'SELECT MIN(TRIM(dl.language)) AS name, COUNT(DISTINCT dl.doctor_id) AS count FROM'
        ' (SELECT u.id AS doctor_id, unnest(p."consultationLanguages") AS language'
        + DOCTOR_FROM + DOCTOR_WHERE + " AND " + consent_exists("languages")
        + ") dl WHERE COALESCE(TRIM(dl.language), '') <> '' GROUP BY LOWER(TRIM(dl.language))"
    )).mappings().all()


def hospital_count(conn) -> int:
    return conn.execute(text(
        f"SELECT COUNT(*) FROM tenants t WHERE {eligible_tenant('t')}")).scalar_one()


def doctor_count(conn) -> int:
    return conn.execute(text(
        "SELECT COUNT(DISTINCT u.id)" + DOCTOR_FROM + DOCTOR_WHERE)).scalar_one()
