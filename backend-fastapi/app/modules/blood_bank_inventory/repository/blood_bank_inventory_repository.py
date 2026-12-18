"""All data access for the blood-bank inventory. Receives an open connection."""

from app.core.blood_bank import db, http
from app.core.blood_bank.utils import like_pattern, to_timestamp_range
from app.modules.blood_bank_inventory.entity.blood_bank_inventory_entity import CONFIG, NEAR_EXPIRY_STATUSES, TABLE


def list_page(conn, request, tenant_id: str, query: dict, near: dict | None):
    """`near` is None (no window filter), {"none": True} (answer nothing) or
    {"now", "limit"} (expiring within the window)."""
    where, params = [], {}
    for column in ("bloodBankId", "componentCode", "bloodGroup", "status"):
        if query.get(column):
            where.append(f't."{column}" = :{column}')
            params[column] = query[column]
    start, end = to_timestamp_range(query.get("expiresFrom"), query.get("expiresTo"))
    if start:
        where.append('t."expiresAt" >= :expires_from')
        params["expires_from"] = start
    if end:
        where.append('t."expiresAt" < :expires_to')
        params["expires_to"] = end
    if near is not None:
        if near.get("none"):
            where.append("FALSE")
        else:
            statuses = ", ".join(f"'{s}'" for s in NEAR_EXPIRY_STATUSES)
            where += ['t."expiresAt" > :now', 't."expiresAt" <= :near_limit',
                      f"t.status IN ({statuses})"]
            params["now"], params["near_limit"] = near["now"], near["limit"]
    if (query.get("search") or "").strip():
        where.append('(t."componentNumber" ILIKE :term OR EXISTS (SELECT 1 FROM'
                     ' blood_bank_units u WHERE u.id = t."unitId" AND u."deletedAt" IS NULL'
                     ' AND u."unitNumber" ILIKE :term))')
        params["term"] = like_pattern(query["search"])
    return http.list_page(conn, request, CONFIG, TABLE, tenant_id,
                          where=tuple(where), params=params)


def find_component(conn, tenant_id: str, component_id: str):
    return db.find_one(conn, TABLE, tenant_id, id=component_id)


def summary_rows(conn, tenant_id: str, bank) -> list[dict]:
    return db.rows(
        conn,
        'SELECT "bloodGroup", "componentCode", status, count(*) AS count'
        ' FROM blood_bank_components WHERE "tenantId" = :tenant AND "deletedAt" IS NULL'
        + (' AND "bloodBankId" = :bank' if bank else "")
        + ' GROUP BY "bloodGroup", "componentCode", status'
          ' ORDER BY "bloodGroup", "componentCode", status',
        tenant=tenant_id, **({"bank": bank} if bank else {}))


def find_unit(conn, tenant_id: str, unit_id):
    return db.find_one(conn, "blood_bank_units", tenant_id, id=unit_id)


def unit_tests(conn, tenant_id: str, unit_id) -> list:
    return db.find(conn, "blood_bank_tests", tenant_id, unitId=unit_id)


def active_location(conn, tenant_id: str, location_id, bank_id):
    return db.find_one(conn, "blood_bank_storage_locations", tenant_id, id=location_id,
                       bloodBankId=bank_id, status="ACTIVE")


def relocate(conn, component: dict, location_id, user_id) -> dict:
    saved = db.update(conn, TABLE, component,
                      {"storageLocationId": location_id, "updatedByUserId": user_id})
    if saved is component:
        # repo.save in NestJS writes, and so moves the version, even when nothing differs.
        db.execute(conn, f'UPDATE {TABLE} SET "version" = "version" + 1 WHERE id = :id',
                   id=component["id"])
    return saved


def units_by_ids(conn, tenant_id: str, ids: list) -> list:
    return db.find(conn, "blood_bank_units", tenant_id, id=ids)


def names_by_id(conn, tenant_id: str, table: str, ids: list, column: str, **options) -> dict:
    return {r["id"]: r[column] for r in db.find(conn, table, tenant_id, id=ids, **options)}


def holds_of(conn, tenant_id: str, table: str, component_ids: list, status: str) -> list:
    return db.find(conn, table, tenant_id, componentId=component_ids, status=status)
