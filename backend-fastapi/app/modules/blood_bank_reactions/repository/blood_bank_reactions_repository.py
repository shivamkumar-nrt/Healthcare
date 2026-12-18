"""Blood bank reactions data access."""

from app.core.blood_bank import db
from app.modules.blood_bank_reactions.entity.blood_bank_reactions_entity import TABLE, TRANSFUSIONS


def find_reaction(conn, tenant_id: str, reaction_id: str, *, lock: bool = False):
    return db.find_one(conn, TABLE, tenant_id, lock=lock, id=reaction_id)


def find_transfusion_locked(conn, tenant_id: str, transfusion_id: str):
    return db.find_one(conn, TRANSFUSIONS, tenant_id, lock=True, id=transfusion_id)


def insert_reaction(conn, values: dict) -> dict:
    return db.insert(conn, TABLE, values)


def update_reaction(conn, reaction: dict, changes: dict) -> dict:
    return db.update(conn, TABLE, reaction, changes)


def update_transfusion(conn, transfusion: dict, changes: dict) -> dict:
    return db.update(conn, TRANSFUSIONS, transfusion, changes)
