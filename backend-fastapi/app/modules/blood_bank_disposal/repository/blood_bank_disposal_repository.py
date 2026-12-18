"""All data access for blood bank disposals. Receives an open connection; owns no
transactions."""

from app.core.blood_bank import codes, core, db, http
from app.modules.blood_bank_disposal.entity.blood_bank_disposal_entity import CONFIG, OPEN, SELECT, SOURCE, TABLE


def detail(conn, tenant_id: str, disposal_id: str):
    return db.row(conn, f'SELECT {SELECT} FROM {SOURCE} WHERE t.id = :id'
                        ' AND t."tenantId" = :tenant AND t."deletedAt" IS NULL',
                  id=disposal_id, tenant=tenant_id)


def list_page(conn, request, tenant_id: str, response, where: tuple, params: dict):
    return http.list_page(conn, request, CONFIG, TABLE, tenant_id, response,
                          where=where, params=params, select=SELECT, source=SOURCE)


def unit_events(conn, tenant_id: str, unit_id, component_id):
    """Component events plus whole-unit events, not those of sibling components."""
    scope, params = '"componentId" IS NULL', {}
    if component_id:
        scope = '("componentId" IS NULL OR "componentId" = :component)'
        params["component"] = component_id
    return db.rows(conn, 'SELECT * FROM blood_bank_unit_events WHERE "tenantId" = :tenant'
                         f' AND "unitId" = :unit AND {scope} AND "deletedAt" IS NULL'
                         ' ORDER BY "occurredAt" ASC',
                   tenant=tenant_id, unit=unit_id, **params)


def open_for_component(conn, tenant_id: str, component_id):
    return db.find_one(conn, TABLE, tenant_id, componentId=component_id, status=OPEN)


def open_for_unit(conn, tenant_id: str, unit_id):
    return db.find_one(conn, TABLE, tenant_id, unitId=unit_id, status=OPEN)


def unit_has_components(conn, tenant_id: str, unit_id):
    return db.find_one(conn, "blood_bank_components", tenant_id, unitId=unit_id, deleted=True)


def find_file(conn, tenant_id: str, file_id: str):
    return db.find_one(conn, "file_manager_files", tenant_id, id=file_id)


def find_disposal(conn, tenant_id: str, disposal_id: str, lock: bool = False):
    return db.find_one(conn, TABLE, tenant_id, lock=lock, id=disposal_id) if lock \
        else db.find_one(conn, TABLE, tenant_id, id=disposal_id)


def next_number(conn, tenant_id: str) -> str:
    return codes.next_number(conn, tenant_id, "DISPOSAL", "DSP")


def insert_disposal(conn, values: dict) -> dict:
    return db.insert(conn, TABLE, values)


def update_disposal(conn, disposal: dict, changes: dict) -> dict:
    return db.update(conn, TABLE, disposal, changes)


def update_unit(conn, unit: dict, changes: dict) -> dict:
    return db.update(conn, "blood_bank_units", unit, changes)


def lock_component(conn, tenant_id: str, component_id):
    return core.lock_component(conn, tenant_id, component_id)


def lock_unit(conn, tenant_id: str, unit_id):
    return core.lock_unit(conn, tenant_id, unit_id)
