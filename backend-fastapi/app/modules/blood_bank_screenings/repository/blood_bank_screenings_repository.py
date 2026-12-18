"""All data access for donor screenings. Receives an open connection; owns no transactions."""

from app.core.blood_bank import db
from app.modules.blood_bank_screenings.entity.blood_bank_screenings_entity import TABLE


def find_screening(conn, tenant_id: str, screening_id: str, lock: bool = False):
    return db.find_one(conn, TABLE, tenant_id, lock=lock, id=screening_id)


def find_donor(conn, tenant_id: str, donor_id: str):
    return db.find_one(conn, "blood_bank_donors", tenant_id, id=donor_id)


def insert_screening(conn, values: dict) -> dict:
    return db.insert(conn, TABLE, values)


def update_screening(conn, screening: dict, changes: dict) -> dict:
    return db.update(conn, TABLE, screening, changes)
