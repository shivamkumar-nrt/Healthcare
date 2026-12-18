"""Claim settlements: the insurer's payment against a claim."""

from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.core import insurance_gateway as gateway
from app.core import insurance_workflow as workflow
from app.common.guards.auth import User
from app.core.branches import resolve_branch_for_write
from app.common.filters.errors import bad_request, not_found
from app.core.insurance import branch_scope, find, fixed2, iso, journal, load, num
from app.core.insurance_gateway import js_round
from app.modules.insurance_settlements.repository import insurance_settlements_repository as repo
from app.modules.insurance_settlements.service import insurance_settlements_reconciliations_service as reconciliations
from app.modules.insurance_settlements.entity.insurance_settlements_entity import (
    SETTLEMENT_BRANCH as BRANCH, SETTLEMENT_ENTITY as ENTITY, SETTLEMENT_TABLE as TABLE,
)
from app.modules.insurance_settlements.service.insurance_settlements_common_service import (
    claim_names, claim_of, claim_with_link,
)


def _response(conn: Connection, entity: dict) -> dict:
    """toResponse, with Dates still as dates (the journal turns them into {})."""
    linked = claim_names(conn, claim_of(
        conn, entity["claimType"], entity["claimId"], entity["tenantId"], entity["branchId"]))
    approved, settled = num(entity["approvedAmount"]), num(entity["settledAmount"])
    # A short settlement: the difference is still to be recovered from the patient.
    shortfall = (None if approved is None or settled is None
                 else num(js_round(max(0, approved - settled) * 100) / 100))
    branch = entity.get("branch")
    return {
        **{k: entity[k] for k in
           ("id", "branchId", "settlementNumber", "claimType", "claimId", "paymentReference",
            "paymentMode", "settlementDate", "status", "remarks", "createdAt", "updatedAt")},
        "branchName": None if branch is None else branch["name"], **linked,
        "claimedAmount": num(entity["claimedAmount"]), "approvedAmount": approved,
        "deductions": num(entity["deductions"]), "settledAmount": settled,
        "shortfallAmount": shortfall if shortfall and shortfall > 0 else None,
    }


def _out(response: dict) -> dict:
    return {**response, "createdAt": iso(response["createdAt"]),
            "updatedAt": iso(response["updatedAt"])}


def _find(conn: Connection, user: User, row_id: str) -> dict:
    return find(conn, user, TABLE, row_id, "Settlement not found", BRANCH)


def _journaled_change(conn: Connection, request: Request, user: User, entity: dict,
                      old: dict) -> dict:
    hydrated = _find(conn, user, entity["id"])
    journal(conn, request, user, "UPDATE", ENTITY, entity["id"], old, hydrated)
    return _out(_response(conn, hydrated))


def _change(conn: Connection, request: Request, user: User, entity: dict, values: dict) -> dict:
    old = _response(conn, entity)
    # TypeORM: the loaded branch relation wins over a changed branchId.
    if entity.get("branch") is not None:
        values = {k: v for k, v in values.items() if k != "branchId"}
    workflow.save(conn, user, TABLE, entity["id"], values)
    return _journaled_change(conn, request, user, entity, old)


# --- reads -----------------------------------------------------------------

def list_rows(engine: Engine, user: User, request: Request, query: dict):
    where = ['t."tenantId" = :tenant', 't."deletedAt" IS NULL']
    params = {"tenant": user.tenant_id}
    with engine.connect() as conn:
        branch_scope(conn, request, user, 't."branchId"', where, params)
        rows, meta, links = repo.paginate_settlements(conn, query, where, params)
        data = []
        for row in rows:
            entity = load(conn, TABLE, row["id"])
            entity["branch"] = load(conn, "branches", entity["branchId"])
            data.append(_out(_response(conn, entity)))
    return data, meta, links


def get(engine: Engine, user: User, row_id: str) -> dict:
    with engine.connect() as conn:
        return _out(_response(conn, _find(conn, user, row_id)))


# --- create / update / delete ----------------------------------------------

def _existing(conn: Connection, user: User, claim_type: str, claim_id: str,
              status: str | None = None) -> dict | None:
    row_id = repo.settlement_id_for_claim(conn, user.tenant_id, claim_type, claim_id, status)
    return None if row_id is None else load(conn, TABLE, row_id)


def _insert(conn: Connection, user: User, branch_id: str, values: dict) -> str:
    number = workflow.next_number(
        conn, TABLE, "settlementNumber", user.tenant_id, branch_id, "ST")
    return workflow.insert(conn, TABLE, {
        "tenantId": user.tenant_id, "branchId": branch_id, "settlementNumber": number, **values})


def _created(conn: Connection, request: Request, user: User, row_id: str) -> dict:
    hydrated = _find(conn, user, row_id)
    journal(conn, request, user, "CREATE", ENTITY, row_id, None, hydrated)
    return _out(_response(conn, hydrated))


def _claim_in_branch(conn: Connection, user: User, dto_: dict, branch_id: str) -> None:
    if claim_of(conn, dto_["claimType"], dto_["claimId"], user.tenant_id, branch_id) is None:
        raise bad_request("Selected claim does not belong to this branch.")


def create(engine: Engine, user: User, request: Request, dto_: dict) -> dict:
    with engine.begin() as conn:
        branch_id = resolve_branch_for_write(conn, user, dto_.get("branchId"))
        _claim_in_branch(conn, user, dto_, branch_id)
        # A claim is settled once, or the insurer's payment is counted twice.
        settled = _existing(conn, user, dto_["claimType"], dto_["claimId"], "SETTLED")
        if settled:
            raise bad_request("This claim has already been settled under"
                              f" {settled['settlementNumber']}.")
        claim = claim_of(conn, dto_["claimType"], dto_["claimId"], user.tenant_id)
        if claim and claim["status"] == "SETTLED":
            raise bad_request("This claim has already been settled.")
        row_id = _insert(conn, user, branch_id, {
            "claimType": dto_["claimType"], "claimId": dto_["claimId"],
            "claimedAmount": fixed2(dto_["claimedAmount"]), "status": "PENDING"})
        return _created(conn, request, user, row_id)


def update(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = _find(conn, user, row_id)
        if entity["status"] != "PENDING":
            raise bad_request("Only a pending settlement can be edited.")
        branch_id = resolve_branch_for_write(conn, user, dto_.get("branchId"))
        _claim_in_branch(conn, user, dto_, branch_id)
        return _change(conn, request, user, entity, {
            "branchId": branch_id, "claimType": dto_["claimType"], "claimId": dto_["claimId"],
            "claimedAmount": fixed2(dto_["claimedAmount"])})


def remove(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        entity = _find(conn, user, row_id)
        if entity["status"] != "PENDING":
            raise bad_request("Only a pending settlement can be deleted.")
        old = _response(conn, entity)
        repo.soft_delete_settlement(conn, entity["id"], user.tenant_id)
        journal(conn, request, user, "DELETE", ENTITY, entity["id"], old, None)
        return _out(old)


# --- the life of a settlement ----------------------------------------------

def process(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = _find(conn, user, row_id)
        if entity["status"] != "PENDING":
            raise bad_request("Only a pending settlement can be moved to processing.")
        values = {"status": "PROCESSING"}
        for name in ("approvedAmount", "deductions"):
            if name in dto_:
                if dto_[name] is None:  # `null.toFixed` in the NestJS service
                    raise TypeError(f"{name} is null")
                values[name] = fixed2(dto_[name])
        remarks = (dto_.get("remarks") or "").strip()
        if remarks:
            values["remarks"] = remarks
        return _change(conn, request, user, entity, values)


def settle(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = _find(conn, user, row_id)
        if entity["status"] not in ("PROCESSING", "PENDING"):
            raise bad_request("Only a pending or processing settlement can be marked settled.")
        claim = claim_of(conn, entity["claimType"], entity["claimId"], user.tenant_id)
        settled = fixed2(dto_["settledAmount"])
        if claim is None:
            ceiling = entity["approvedAmount"] or entity["claimedAmount"]
        else:
            asked = claim.get("requestedAmount", claim.get("claimedAmount"))
            ceiling = asked if claim["approvedAmount"] is None else claim["approvedAmount"]
        if float(settled) > float(ceiling):
            raise bad_request("Settled amount cannot exceed the approved amount.")
        reference = dto_["paymentReference"].strip()
        values = {"status": "SETTLED", "settledAmount": settled, "paymentReference": reference,
                  "paymentMode": dto_["paymentMode"], "settlementDate": dto_["settlementDate"]}
        remarks = (dto_.get("remarks") or "").strip()
        if remarks:
            values["remarks"] = remarks
        old = _response(conn, entity)
        workflow.save(conn, user, TABLE, entity["id"], values)
        # The claim follows, so it never reads APPROVED beside a SETTLED settlement.
        if claim is not None and claim["status"] != "SETTLED":
            workflow.save(conn, user, claim_table(entity), claim["id"], {
                "status": "SETTLED", "settledAmount": settled, "settlementReference": reference,
                "settledAt": datetime.now(UTC)})
        return _journaled_change(conn, request, user, entity, old)


def claim_table(entity: dict) -> str:
    return "cashless_claims" if entity["claimType"] == "CASHLESS_CLAIM" else "reimbursement_claims"


def mark_failed(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = _find(conn, user, row_id)
        if entity["status"] not in ("PENDING", "PROCESSING"):
            raise bad_request("Only a pending or processing settlement can be marked failed.")
        return _change(conn, request, user, entity,
                       {"status": "FAILED", "remarks": dto_["remarks"].strip()})


def dispute(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = _find(conn, user, row_id)
        if entity["status"] != "SETTLED":
            raise bad_request("Only a settled record can be disputed.")
        return _change(conn, request, user, entity, {
            "status": "DISPUTED", "remarks": workflow.append(
                entity["remarks"], f"Dispute: {dto_['remarks'].strip()}")})


def cancel(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        entity = _find(conn, user, row_id)
        if entity["status"] in ("SETTLED", "CANCELLED"):
            raise bad_request(f"A {entity['status'].lower()} settlement cannot be cancelled.")
        return _change(conn, request, user, entity, {"status": "CANCELLED"})


# --- VINGS -----------------------------------------------------------------

def _sync(conn: Connection, request: Request, user: User, row_id: str) -> dict:
    entity = _find(conn, user, row_id)
    if entity["status"] in ("SETTLED", "CANCELLED"):
        raise bad_request(f"A {entity['status'].lower()} settlement cannot be synced with VINGS.")
    if entity["claimType"] != "CASHLESS_CLAIM" or not entity["claimId"]:
        raise bad_request("Only cashless claims can be synced with Vidal VINGS gateway.")
    claim = claim_of(conn, "CASHLESS_CLAIM", entity["claimId"], user.tenant_id)
    link = None if claim is None else claim_with_link(conn, dict(claim))["patientInsuranceLink"]
    tpa = None if link is None else link["tpa"]
    if not workflow.is_vidal(link):
        name = (tpa or {}).get("name") or "an insurer without VINGS integration"
        raise bad_request(f"This settlement's claim is linked to {name}. VINGS auto-sync is only"
                          " available for Vidal Health TPA.")

    old = _response(conn, entity)
    approved = float(claim["approvedAmount"] or 0) or float(entity["claimedAmount"] or 0)
    result = gateway.vings(conn, entity["tenantId"], entity["branchId"], "settlement", {
        k: v for k, v in {
            "claimReference": claim["claimNumber"] or entity["settlementNumber"],
            "vingsClaimId": claim["settlementReference"] or None,
            "claimedAmount": num(entity["claimedAmount"]), "approvedAmount": num(approved),
        }.items() if v is not None})
    settled = fixed2(result["settledAmount"])
    note = f"[VINGS ({result['mode']})]: {result['remarks']}"
    workflow.save(conn, user, TABLE, entity["id"], {
        "status": "SETTLED", "settledAmount": settled, "paymentReference": result["utrNumber"],
        "paymentMode": result["paymentMode"], "settlementDate": result["settlementDate"],
        "remarks": f"{entity['remarks']}\n{note}" if entity["remarks"] else note})
    workflow.save(conn, user, "cashless_claims", claim["id"], {
        "status": "SETTLED", "settledAmount": settled, "settledAt": datetime.now(UTC)})
    try:
        with conn.begin_nested():
            reconciliations.auto_from_settlement(conn, request, user, entity["id"])
    except Exception:  # the settlement stands even if reconciliation cannot be provisioned
        pass
    return _journaled_change(conn, request, user, entity, old)


def sync_vings(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        return _sync(conn, request, user, row_id)


def _cashless(conn: Connection, user: User, claim_type: str, claim_id: str,
              refused: str) -> dict:
    if claim_type != "CASHLESS_CLAIM":
        raise bad_request(refused)
    claim = load(conn, "cashless_claims", claim_id, user.tenant_id)
    if claim is None:
        raise not_found("Cashless claim not found.")
    return claim


def _pending_for(conn: Connection, user: User, claim: dict) -> str:
    asked = float(claim["requestedAmount"] or 0) or float(claim["approvedAmount"] or 0)
    return _insert(conn, user, claim["branchId"], {
        "claimType": "CASHLESS_CLAIM", "claimId": claim["id"], "claimedAmount": fixed2(asked),
        "status": "PENDING"})


def from_claim(engine: Engine, user: User, request: Request, claim_type: str,
               claim_id: str) -> dict:
    with engine.begin() as conn:
        claim = _cashless(conn, user, claim_type, claim_id,
                          "Only cashless claims can be converted to settlement directly.")
        existing = _existing(conn, user, "CASHLESS_CLAIM", claim["id"])
        if existing:
            existing["branch"] = load(conn, "branches", existing["branchId"])
            return _out(_response(conn, existing))
        return _created(conn, request, user, _pending_for(conn, user, claim))


def sync_from_claim(engine: Engine, user: User, request: Request, claim_type: str,
                    claim_id: str) -> dict:
    with engine.begin() as conn:
        claim = _cashless(conn, user, claim_type, claim_id,
                          "VINGS auto-sync is currently supported for cashless claims only.")
        existing = _existing(conn, user, "CASHLESS_CLAIM", claim["id"])
        row_id = existing["id"] if existing else _pending_for(conn, user, claim)
    # The new record stays even when the sync below is refused, as in NestJS.
    with engine.begin() as conn:
        return _sync(conn, request, user, row_id)


def record_settled_claim(conn: Connection, user: User, claim_type: str, claim_id: str,
                         branch_id: str, claimed: str, approved: str | None, settled: str,
                         reference: str, remarks: str | None) -> None:
    """The settlement record of a claim settled on its own screen; same transaction."""
    today = datetime.now(UTC).date().isoformat()
    existing = _existing(conn, user, claim_type, claim_id)
    if existing and existing["status"] == "SETTLED":
        return
    values = {"status": "SETTLED", "settledAmount": settled, "paymentReference": reference,
              "settlementDate": today}
    if existing:
        if remarks:
            values["remarks"] = (f"{existing['remarks']}\n{remarks}" if existing["remarks"]
                                 else remarks)
        workflow.save(conn, user, TABLE, existing["id"], values)
        return
    _insert(conn, user, branch_id, {
        "claimType": claim_type, "claimId": claim_id, "claimedAmount": claimed,
        "approvedAmount": approved, "paymentMode": "OTHER", "remarks": remarks, **values})
