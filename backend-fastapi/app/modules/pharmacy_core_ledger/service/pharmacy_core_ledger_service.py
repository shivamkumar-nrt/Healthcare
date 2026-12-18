"""Tamper evidence over the stock ledger and activity log (pharmacy.ledger-seal.ts).

The canonical text must match NestJS byte for byte: either server verifies the other's seals.
"""

import hashlib
import json
from datetime import date

from sqlalchemy.engine import Connection

from app.common.filters.errors import bad_request
from app.core.dto import check
from app.core.jsnum import local_iso
from app.core.pharmacy_common import dto_query, entity, num, scoped_query
from app.common.interceptors.response import iso_utc
from app.modules.pharmacy_core_ledger.repository import pharmacy_core_ledger_repository as repo
from app.modules.pharmacy_core_ledger.dto.pharmacy_core_ledger_dto import LIST_QUERY, SEAL, VERIFY_QUERY
from app.modules.pharmacy_core_ledger.entity.pharmacy_core_ledger_entity import FIELD, NUL, ROW


def _number(value):
    return None if value is None else num(value)


def _uuid(value):
    return None if value is None else str(value)


def _json(value):
    """JSON.stringify of a jsonb column; a falsy document hashes as null."""
    if value is None or value == "" or value is False or (type(value) in (int, float) and not value):
        return None
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


def _rows(conn: Connection, tenant_id: str, scope: str, start: str, end: str) -> list[tuple]:
    if scope == "StockLedger":
        rows = repo.stock_transactions(conn, tenant_id, start, end)
        return [(str(r["id"]), local_iso(r["transactionDate"]), {
            "code": r["code"], "medicineId": _uuid(r["medicineId"]), "batchId": _uuid(r["batchId"]),
            "type": r["type"], "quantity": _number(r["quantity"] or 0),
            "previousStock": _number(r["previousStock"] or 0),
            "newStock": _number(r["newStock"] or 0), "unitPrice": _number(r["unitPrice"]),
            "amount": _number(r["amount"]), "referenceType": r["referenceType"],
            "referenceId": _uuid(r["referenceId"]), "reason": r["reason"],
            "createdBy": _uuid(r["createdBy"])}) for r in rows]
    rows = repo.activity_logs(conn, tenant_id, start, end)
    return [(str(r["id"]), iso_utc(r["createdAt"]), {
        "actorUserId": _uuid(r["actorUserId"]), "actorNamespace": r["actorNamespace"],
        "action": r["action"], "entityType": r["entityType"], "entityId": _uuid(r["entityId"]),
        "oldData": _json(r["oldData"]), "newData": _json(r["newData"]),
        "requestId": _uuid(r["requestId"])}) for r in rows]


def _units(value: str) -> int:
    """JavaScript's String.length: UTF-16 code units."""
    return len(value.encode("utf-16-le", "surrogatepass")) // 2


def _canonical(row_id: str, occurred: str, fields: dict) -> str:
    parts = [row_id, occurred]
    for key in sorted(fields):
        value = fields[key]
        if value is None:
            parts.append(f"{key}={NUL}null")
        elif isinstance(value, bool):
            parts.append(f"{key}={NUL}bool:{str(value).lower()}")
        elif isinstance(value, (int, float)):
            parts.append(f"{key}={NUL}num:{value}")
        else:
            parts.append(f"{key}={NUL}str:{value}")
    return FIELD.join(parts)


def _hash(rows: list[tuple]) -> tuple[str, int]:
    ordered = sorted(rows, key=lambda r: (r[1], r[0]))
    digest = hashlib.sha256(f"rows:{len(ordered)}{ROW}".encode())
    for row in ordered:
        line = _canonical(*row)
        digest.update(f"{_units(line)}:{line}{ROW}".encode("utf-8", "replace"))
    return digest.hexdigest(), len(ordered)


def _chain(previous: str | None, content: str) -> str:
    return hashlib.sha256(f"{previous or 'genesis'}{FIELD}{content}".encode()).hexdigest()


def seal(conn: Connection, user, dto: dict) -> dict:
    scope, start, end = dto["scope"], dto["periodStart"], dto["periodEnd"]
    if end >= date.today().isoformat():
        raise bad_request("A period can only be sealed once it has ended. Sealing today would seal"
                          " a day still being written to, and every later entry would then read as"
                          " tampering.")
    if end < start:
        raise bad_request("A period cannot end before it starts.")
    tenant = user.tenant_id
    if repo.period_sealed(conn, tenant, scope, start, end):
        raise bad_request(f"{scope} is already sealed for {start} to {end}. A period is sealed"
                          " once; re-sealing it would let an edit be covered by a fresh seal.")
    content, count = _hash(_rows(conn, tenant, scope, start, end))
    previous = repo.latest_seal(conn, tenant, scope)
    before = previous["chainHash"] if previous else None
    saved = repo.insert_seal(conn, {
        "tenantId": tenant, "scope": scope, "periodStart": start, "periodEnd": end,
        "rowCount": count, "contentHash": content, "previousChainHash": before,
        "chainHash": _chain(before, content), "sealedBy": user.id})
    return entity(saved)


def list_seals(conn: Connection, tenant_id: str, scope: str | None) -> list:
    return [entity(r) for r in repo.list_all(conn, tenant_id, scope)]


def verify(conn: Connection, tenant_id: str, scope: str) -> dict:
    seals = repo.list_in_order(conn, tenant_id, scope)
    checks, previous = [], None
    for item in sorted(seals, key=lambda s: (str(s["periodStart"]), str(s["periodEnd"]))):
        start, end = str(item["periodStart"]), str(item["periodEnd"])
        content, count = _hash(_rows(conn, tenant_id, scope, start, end))
        sealed = item["rowCount"]
        if _chain(previous, item["contentHash"]) != item["chainHash"]:
            verdict, detail = "chain-broken", (
                "This seal does not follow from the one before it. The seal record itself has been"
                " altered, or a seal between them was removed.")
        elif content == item["contentHash"]:
            verdict, detail = "intact", "Unchanged since sealing."
        elif count != sealed:
            removed = ("Rows have been removed." if count < sealed
                       else "Rows have been inserted into a closed period.")
            verdict, detail = "row-count-changed", (
                f"Sealed with {sealed} rows; {count} are there now. {removed}")
        else:
            verdict, detail = "content-changed", (
                "The same number of rows, but at least one of them has been altered since it was"
                " sealed.")
        checks.append({"sealId": str(item["id"]), "periodStart": start, "periodEnd": end,
                       "verdict": verdict, "expectedRowCount": sealed, "actualRowCount": count,
                       "detail": detail})
        previous = item["chainHash"]
    broken = next((c for c in checks if c["verdict"] != "intact"), None)
    coverage = (f"Sealed from {seals[0]['periodStart']} to {seals[-1]['periodEnd']}." if seals
                else "Nothing has been sealed yet, so there is nothing to verify against.")
    return {"scope": scope, "sealCount": len(seals), "checks": checks, "intact": not broken,
            "firstBreakAt": broken["periodStart"] if broken else None, "coverage": coverage}


# ------------------------------------------------------------------ engine-level entry points

def _query(engine, request, user, fields) -> dict:
    with engine.connect() as conn:
        return dto_query(scoped_query(conn, user, request), fields)


def list_for(engine, request, user) -> list:
    query = _query(engine, request, user, LIST_QUERY)
    with engine.connect() as conn:
        return list_seals(conn, user.tenant_id, query.get("scope"))


def seal_period(engine, user, body) -> dict:
    check(body, SEAL)
    with engine.begin() as conn:
        return seal(conn, user, body)


def verify_for(engine, request, user) -> dict:
    query = _query(engine, request, user, VERIFY_QUERY)
    with engine.connect() as conn:
        return verify(conn, user.tenant_id, query["scope"])
