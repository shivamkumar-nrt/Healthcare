"""Payment reconciliation: what the bank received against what was settled."""

import time
from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.core import insurance_workflow as workflow
from app.common.guards.auth import User
from app.core.branches import resolve_branch_for_write
from app.common.filters.errors import bad_request, not_found
from app.core.insurance import branch_scope, find, fixed2, iso, journal, load, num
from app.modules.insurance_settlements.repository import insurance_settlements_repository as repo
from app.modules.insurance_settlements.entity.insurance_settlements_entity import (
    RECONCILIATION_ENTITY as ENTITY, RECONCILIATION_RELATIONS as RELATIONS,
    RECONCILIATION_TABLE as TABLE,
)
from app.modules.insurance_settlements.service.insurance_settlements_common_service import claim_names, claim_of


def _response(conn: Connection, entity: dict) -> dict:
    settlement, branch = entity.get("settlement"), entity.get("branch")
    claim = None if settlement is None else claim_of(
        conn, settlement["claimType"], settlement["claimId"], None)
    return {
        **{k: entity[k] for k in
           ("id", "branchId", "settlementId", "reconciliationNumber", "bankReference",
            "reconciliationDate", "status", "remarks", "createdAt", "updatedAt")},
        "branchName": None if branch is None else branch["name"],
        "settlementNumber": None if settlement is None else settlement["settlementNumber"],
        **claim_names(conn, claim),
        "expectedAmount": num(entity["expectedAmount"]),
        "receivedAmount": num(entity["receivedAmount"]), "variance": num(entity["variance"]),
    }


def _out(response: dict) -> dict:
    return {**response, "createdAt": iso(response["createdAt"]),
            "updatedAt": iso(response["updatedAt"])}


def _find(conn: Connection, user: User, row_id: str) -> dict:
    return find(conn, user, TABLE, row_id, "Reconciliation record not found", RELATIONS)


def list_rows(engine: Engine, user: User, request: Request, query: dict):
    where = ['t."tenantId" = :tenant', 't."deletedAt" IS NULL']
    params = {"tenant": user.tenant_id}
    with engine.connect() as conn:
        branch_scope(conn, request, user, 't."branchId"', where, params)
        rows, meta, links = repo.paginate_reconciliations(conn, query, where, params)
        data = []
        for row in rows:
            entity = load(conn, TABLE, row["id"])
            for name, (column, table, _) in RELATIONS.items():
                entity[name] = load(conn, table, entity[column])
            data.append(_out(_response(conn, entity)))
    return data, meta, links


def get(engine: Engine, user: User, row_id: str) -> dict:
    with engine.connect() as conn:
        return _out(_response(conn, _find(conn, user, row_id)))


def _number(conn: Connection, user: User, branch_id: str) -> str:
    return workflow.next_number(
        conn, TABLE, "reconciliationNumber", user.tenant_id, branch_id, "RC")


def _existing(conn: Connection, user: User, settlement_id: str) -> str | None:
    row_id = repo.reconciliation_id_for_settlement(conn, user.tenant_id, settlement_id)
    return None if row_id is None else str(row_id)


def create(engine: Engine, user: User, request: Request, dto_: dict) -> dict:
    with engine.begin() as conn:
        branch_id = resolve_branch_for_write(conn, user, dto_.get("branchId"))
        settlement = workflow.row_in_branch(
            conn, "claim_settlements", dto_["settlementId"], user.tenant_id, branch_id,
            "Selected settlement does not belong to this branch.")
        if settlement["status"] != "SETTLED":
            raise bad_request("Only a settled settlement can be reconciled.")
        if _existing(conn, user, settlement["id"]):
            raise bad_request("A reconciliation record already exists for this settlement.")
        expected = settlement["settledAmount"]
        row_id = workflow.insert(conn, TABLE, {
            "tenantId": user.tenant_id, "branchId": branch_id, "settlementId": settlement["id"],
            "reconciliationNumber": _number(conn, user, branch_id),
            "expectedAmount": settlement["claimedAmount"] if expected is None else expected,
            "status": "PENDING"})
        hydrated = _find(conn, user, row_id)
        journal(conn, request, user, "CREATE", ENTITY, row_id, None, hydrated)
        return _out(_response(conn, hydrated))


def remove(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        entity = _find(conn, user, row_id)
        if entity["status"] != "PENDING":
            raise bad_request("Only a pending reconciliation can be deleted.")
        old = _response(conn, entity)
        repo.soft_delete_reconciliation(conn, entity["id"], user.tenant_id)
        journal(conn, request, user, "DELETE", ENTITY, entity["id"], old, None)
        return _out(old)


def _change(conn: Connection, request: Request, user: User, entity: dict, values: dict) -> dict:
    old = _response(conn, entity)
    workflow.save(conn, user, TABLE, entity["id"], values)
    hydrated = _find(conn, user, entity["id"])
    journal(conn, request, user, "UPDATE", ENTITY, entity["id"], old, hydrated)
    return _out(_response(conn, hydrated))


def reconcile(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = _find(conn, user, row_id)
        if entity["status"] != "PENDING":
            raise bad_request("Only a pending reconciliation can be reconciled.")
        variance = float(dto_["receivedAmount"]) - float(entity["expectedAmount"])
        values = {
            "receivedAmount": fixed2(dto_["receivedAmount"]), "variance": fixed2(variance),
            "bankReference": dto_["bankReference"].strip(),
            "reconciliationDate": dto_["reconciliationDate"],
            "status": "RECONCILED" if variance == 0
            else "SHORT_SETTLEMENT" if variance < 0 else "EXCESS_SETTLEMENT"}
        remarks = (dto_.get("remarks") or "").strip()
        if remarks:
            values["remarks"] = remarks
        return _change(conn, request, user, entity, values)


def dispute(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = _find(conn, user, row_id)
        if entity["status"] not in ("RECONCILED", "SHORT_SETTLEMENT", "EXCESS_SETTLEMENT"):
            raise bad_request("Only a reconciled (or short/excess settlement) record can be"
                              " disputed.")
        return _change(conn, request, user, entity, {
            "status": "DISPUTED", "remarks": workflow.append(
                entity["remarks"], f"Dispute: {dto_['remarks'].strip()}")})


def auto_from_settlement(conn: Connection, request: Request, user: User,
                         settlement_id: str) -> dict:
    settlement = load(conn, "claim_settlements", settlement_id, user.tenant_id)
    if settlement is None:
        raise not_found("Settlement not found.")
    if settlement["status"] != "SETTLED":
        raise bad_request("Only a settled record can be auto-reconciled.")

    amount = (float(settlement["settledAmount"] or 0)
              or float(settlement["claimedAmount"] or 0))
    bank = settlement["paymentReference"] or f"UTR-{int(time.time() * 1000)}"
    note = f"Auto-reconciled with settlement remittance (UTR: {bank})."
    values = {"receivedAmount": fixed2(amount), "variance": "0.00", "bankReference": bank,
              "reconciliationDate": settlement["settlementDate"]
              or datetime.now(UTC).date().isoformat(), "status": "RECONCILED"}
    row_id = _existing(conn, user, settlement["id"])
    old = None
    if row_id is None:
        row_id = workflow.insert(conn, TABLE, {
            "tenantId": user.tenant_id, "branchId": settlement["branchId"],
            "settlementId": settlement["id"],
            "reconciliationNumber": _number(conn, user, settlement["branchId"]),
            "expectedAmount": fixed2(amount), "remarks": note, **values})
    else:
        entity = load(conn, TABLE, row_id)
        # NestJS snapshots this row without its relations.
        old = _response(conn, entity)
        values["remarks"] = f"{entity['remarks']}\n{note}" if entity["remarks"] else note
        workflow.save(conn, user, TABLE, row_id, values)
    hydrated = _find(conn, user, row_id)
    journal(conn, request, user, "CREATE" if old is None else "UPDATE", ENTITY, row_id, old,
            hydrated)
    return _out(_response(conn, hydrated))


def auto_reconcile(engine: Engine, user: User, request: Request, settlement_id: str) -> dict:
    with engine.begin() as conn:
        return auto_from_settlement(conn, request, user, settlement_id)
