"""All SQL for credit notes. Receives an open connection; owns no transactions."""

from app.core.pharmacy_common import fetch_all, fetch_one
from app.modules.pharmacy_core_credit_notes.entity.pharmacy_core_credit_notes_entity import NOTES_TABLE


def find_notes(conn, where: list, params: dict) -> list:
    return fetch_all(conn, f"SELECT * FROM {NOTES_TABLE} WHERE {' AND '.join(where)}"
                           ' ORDER BY "noteDate" DESC, "noteNumber" DESC', **params)


def children(conn, table: str, note_id, order: str = "") -> list:
    return fetch_all(conn, f'SELECT * FROM {table} WHERE "creditNoteId" = :n'
                           f' AND "deletedAt" IS NULL {order}', n=note_id)


def find_medicine_units(conn, medicine_id):
    return fetch_one(
        conn, 'SELECT "salesUnitLabel", "purchaseUnitLabel", "unitsPerPurchaseUnit"'
              ' FROM pharmacy_medicines WHERE id = :i AND "deletedAt" IS NULL',
        i=medicine_id)
