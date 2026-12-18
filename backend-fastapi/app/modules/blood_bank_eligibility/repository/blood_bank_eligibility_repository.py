"""Blood bank eligibility data access."""

from app.core.blood_bank import db
from app.modules.blood_bank_eligibility.entity.blood_bank_eligibility_entity import DONORS, TABLE


def find_donors(conn, tenant_id: str, donor_ids: list[str]) -> list[dict]:
    return db.find(conn, DONORS, tenant_id, id=donor_ids)


def find_assessment(conn, tenant_id: str, assessment_id: str):
    return db.find_one(conn, TABLE, tenant_id, id=assessment_id)


def find_donor_locked(conn, tenant_id: str, donor_id: str):
    return db.find_one(conn, DONORS, tenant_id, lock=True, id=donor_id)


def insert_assessment(conn, values: dict) -> dict:
    return db.insert(conn, TABLE, values)


def update_donor(conn, donor: dict, changes: dict) -> dict:
    return db.update(conn, DONORS, donor, changes)
