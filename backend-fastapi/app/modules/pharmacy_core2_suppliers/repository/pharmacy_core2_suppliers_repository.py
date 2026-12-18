"""All SQL for suppliers, outside doctors and prescribers. Owns no transactions."""

from app.core.pharmacy_common import fetch_all, fetch_one
from app.common.pipes.pagination import paginate
from app.modules.pharmacy_core2_suppliers.entity.pharmacy_core2_suppliers_entity import CONFIG


def paginate_suppliers(conn, tenant, query) -> tuple:
    return paginate(
        conn, query, CONFIG, select="s.*", source="pharmacy_suppliers s",
        where=['s."tenantId" = :tenant', 's."deletedAt" IS NULL', 's."isActive" = true'],
        params={"tenant": tenant})


def supplier_options(conn, tenant, include_inactive) -> list[dict]:
    active = "" if include_inactive else " AND status = 'Active'"
    return fetch_all(
        conn, 'SELECT id, code, name FROM pharmacy_suppliers WHERE "tenantId" = :t'
              f' AND "isActive" = true AND "deletedAt" IS NULL{active} ORDER BY name ASC',
        t=tenant)


def supplier_by_gstin(conn, tenant, gstin) -> dict | None:
    return fetch_one(conn, 'SELECT id FROM pharmacy_suppliers WHERE "tenantId" = :t'
                           ' AND gstin = :g AND "deletedAt" IS NULL LIMIT 1',
                     t=tenant, g=gstin)


def inactive_by_gstin(conn, tenant, gstin) -> dict | None:
    return fetch_one(
        conn, 'SELECT * FROM pharmacy_suppliers WHERE "tenantId" = :t AND gstin = :g'
              ' AND "isActive" = false AND "deletedAt" IS NULL LIMIT 1',
        t=tenant, g=gstin)


def active_holder(conn, tenant, condition, value, exclude) -> dict | None:
    """An active supplier whose `condition` expression equals `value`, other than `exclude`."""
    other = ' AND id <> :x' if exclude else ""
    return fetch_one(conn, 'SELECT name, code FROM pharmacy_suppliers WHERE "tenantId" = :t'
                           ' AND "isActive" = true AND "deletedAt" IS NULL'
                           f' AND {condition} = :v{other} LIMIT 1',
                     t=tenant, v=value, **({"x": exclude} if exclude else {}))


def list_doctors(conn, tenant, include_inactive, search) -> list[dict]:
    where = ['"tenantId" = :t', '"deletedAt" IS NULL']
    params: dict = {"t": tenant}
    if not include_inactive:
        where.append('"isActive" = true')
    term = (search or "").strip()
    if term:
        where.append('(name ILIKE :q OR "registrationNo" ILIKE :q OR phone ILIKE :q'
                     ' OR "clinicName" ILIKE :q)')
        params["q"] = f"%{term}%"
    return fetch_all(conn, 'SELECT * FROM pharmacy_outside_doctors WHERE '
                           f'{" AND ".join(where)} ORDER BY name ASC LIMIT 500', **params)


def doctor_usage(conn, tenant, doctor_ids: list) -> list[dict]:
    return fetch_all(
        conn, 'SELECT "outsideDoctorId" AS id, COUNT(id) AS bills, MAX("invoiceDate") AS last'
              ' FROM pharmacy_pos_sales WHERE "tenantId" = :t AND kind = \'Sale\''
              ' AND "deletedAt" IS NULL AND "outsideDoctorId" = ANY(CAST(:ids AS uuid[]))'
              ' GROUP BY 1', t=tenant, ids=doctor_ids)


def doctor_by_registration(conn, tenant, value, self_id=None) -> dict | None:
    other = " AND id <> :x" if self_id else ""
    return fetch_one(conn, 'SELECT name FROM pharmacy_outside_doctors WHERE "tenantId" = :t'
                           ' AND "deletedAt" IS NULL AND LOWER("registrationNo") = LOWER(:v)'
                           f'{other} LIMIT 1', t=tenant, v=value,
                     **({"x": self_id} if self_id else {}))


def prescribers(conn, tenant) -> list[dict]:
    return fetch_all(
        conn, 'SELECT p."userId", p."firstName", p."lastName", p."licenseNo" FROM user_profiles p'
              ' JOIN users u ON u.id = p."userId" AND u."deletedAt" IS NULL'
              ' JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
              ' WHERE u."tenantId" = :t AND u."isActive" = true AND p."deletedAt" IS NULL'
              " AND COALESCE(p.\"licenseNo\", '') <> ''"
              " AND (LOWER(COALESCE(r.name, '')) LIKE '%doctor%'"
              " OR LOWER(COALESCE(r.name, '')) LIKE '%dermatolog%'"
              " OR LOWER(COALESCE(r.name, '')) LIKE '%aesthetic consultant%')"
              ' ORDER BY p."firstName" ASC, p."lastName" ASC', t=tenant)
