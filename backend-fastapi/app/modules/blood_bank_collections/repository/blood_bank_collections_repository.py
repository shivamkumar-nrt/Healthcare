"""All data access for blood bank collections. Receives an open connection; owns no
transactions."""

from app.core.blood_bank import codes, db, http
from app.modules.blood_bank_collections.entity.blood_bank_collections_entity import CONFIG, TABLE


def donors_by_ids(conn, tenant_id: str, ids: list):
    return db.find(conn, "blood_bank_donors", tenant_id, id=ids)


def units_by_collections(conn, tenant_id: str, ids: list):
    return db.find(conn, "blood_bank_units", tenant_id, collectionId=ids)


def list_page(conn, request, tenant_id: str, where: list, params: dict, source: str):
    return http.list_page(conn, request, CONFIG, TABLE, tenant_id, where=where,
                          params=params, source=source)


def find_collection(conn, tenant_id: str, collection_id: str, lock: bool = False):
    if lock:
        return db.find_one(conn, TABLE, tenant_id, lock=True, id=collection_id)
    return db.find_one(conn, TABLE, tenant_id, id=collection_id)


def next_collection_number(conn, tenant_id: str) -> str:
    return codes.next_number(conn, tenant_id, "COLLECTION", "COL")


def next_unit_number(conn, tenant_id: str, prefix: str) -> str:
    return codes.next_number(conn, tenant_id, "UNIT", prefix)


def insert_collection(conn, values: dict) -> dict:
    return db.insert(conn, TABLE, values)


def update_collection(conn, collection: dict, changes: dict) -> dict:
    return db.update(conn, TABLE, collection, changes)


def insert_unit(conn, values: dict) -> dict:
    return db.insert(conn, "blood_bank_units", values)


def insert_test(conn, values: dict) -> dict:
    return db.insert(conn, "blood_bank_tests", values)


def consume_assessment(conn, collection_id: str, assessment_id: str, tenant_id: str):
    """Compare-and-set: two concurrent collections cannot both consume one assessment."""
    return db.execute(
        conn, 'UPDATE blood_bank_donor_assessments SET "consumedByCollectionId" = :collection,'
              ' "updatedAt" = now() WHERE id = :id AND "tenantId" = :tenant'
              ' AND "consumedByCollectionId" IS NULL',
        collection=collection_id, id=assessment_id, tenant=tenant_id)


def release_assessment(conn, collection_id: str, assessment_id: str, tenant_id: str) -> None:
    db.execute(conn, 'UPDATE blood_bank_donor_assessments SET "consumedByCollectionId" = NULL,'
                     ' "updatedAt" = now() WHERE id = :id AND "tenantId" = :tenant'
                     ' AND "consumedByCollectionId" = :collection',
               id=assessment_id, tenant=tenant_id, collection=collection_id)
