"""Blood bank transfers data access (all SQL for the module)."""

from app.core.blood_bank import db
from app.modules.blood_bank_transfers.entity.blood_bank_transfers_entity import CLAIMING_STATUSES, ITEMS, TABLE

COMPONENTS = "blood_bank_components"


def find_items(conn, tenant_id: str, transfer_ids: list) -> list[dict]:
    return db.find(conn, ITEMS, tenant_id, order='"createdAt" ASC, ctid ASC', transferId=transfer_ids)


def find_items_by_component_order(conn, tenant_id: str, transfer_id: str) -> list[dict]:
    return db.find(conn, ITEMS, tenant_id, order='"componentId" ASC', transferId=transfer_id)


def find_items_of(conn, tenant_id: str, transfer_id: str) -> list[dict]:
    return db.find(conn, ITEMS, tenant_id, transferId=transfer_id)


def find_components(conn, tenant_id: str, component_ids: list) -> list[dict]:
    return db.find(conn, COMPONENTS, tenant_id, id=component_ids)


def find_transfer(conn, tenant_id: str, transfer_id: str, *, lock: bool = False):
    return db.find_one(conn, TABLE, tenant_id, lock=lock, id=transfer_id)


def insert_transfer(conn, values: dict) -> dict:
    return db.insert(conn, TABLE, values)


def update_transfer(conn, transfer: dict, changes: dict) -> dict:
    return db.update(conn, TABLE, transfer, changes)


def insert_item(conn, values: dict) -> dict:
    return db.insert(conn, ITEMS, values)


def update_item(conn, item: dict, changes: dict) -> dict:
    return db.update(conn, ITEMS, item, changes)


def delete_items(conn, item_ids: list) -> None:
    db.execute(conn, f"DELETE FROM {ITEMS} WHERE id IN :ids", ids=item_ids)


def find_any_transfer_reason_master(conn, tenant_id: str):
    return db.find_one(conn, "blood_bank_masters", tenant_id, type="TRANSFER_REASON")


def find_storage_location(conn, tenant_id: str, location_id: str, bank_id: str):
    return db.find_one(conn, "blood_bank_storage_locations", tenant_id, id=location_id,
                       bloodBankId=bank_id)


def claims_on(conn, tenant_id: str, component_ids: list, exclude_transfer: str | None) -> list:
    return db.rows(
        conn,
        f'SELECT i."componentId" FROM {ITEMS} i JOIN {TABLE} t ON t.id = i."transferId"'
        ' AND t."deletedAt" IS NULL WHERE i."tenantId" = :tenant AND i."deletedAt" IS NULL'
        ' AND i."componentId" IN :components AND t.status IN :statuses'
        + (" AND t.id <> :excluded" if exclude_transfer else ""),
        tenant=tenant_id, components=component_ids, statuses=CLAIMING_STATUSES,
        **({"excluded": exclude_transfer} if exclude_transfer else {}))


def count_in_flight_elsewhere(conn, tenant_id: str, component_id: str, transfer_id: str,
                              statuses: tuple):
    return db.scalar(
        conn,
        f'SELECT count(*) FROM {ITEMS} i JOIN {TABLE} t ON t.id = i."transferId"'
        ' AND t."deletedAt" IS NULL WHERE i."tenantId" = :tenant AND i."deletedAt" IS NULL'
        ' AND i."componentId" = :component AND t.id <> :transfer AND t.status IN :statuses',
        tenant=tenant_id, component=component_id, transfer=transfer_id, statuses=statuses)
