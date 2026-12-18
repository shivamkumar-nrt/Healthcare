"""Reimbursement claims: the patient paid, and claims the bill back."""

from dataclasses import replace
from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.core import insurance_workflow as workflow
from app.common.guards.auth import User
from app.core.branches import resolve_branch_for_write
from app.common.filters.errors import bad_request
from app.core.insurance import fixed2, num
from app.core.insurance_workflow import append, common_response
from app.modules.insurance_case_claims.entity.insurance_case_claims_entity import (
    REIMBURSEMENT_ENTITY, REIMBURSEMENT_PAGINATION, REIMBURSEMENT_RELATIONS, REIMBURSEMENT_TABLE)
from app.modules.insurance_settlements.service.insurance_settlements_settlements_service import record_settled_claim


def _response(entity: dict) -> dict:
    return {
        **common_response(entity),
        **{k: entity[k] for k in
           ("claimNumber", "diagnosis", "treatmentDate", "billReference", "settlementReference",
            "status", "submittedAt", "decisionAt", "settledAt", "remarks")},
        **{k: num(entity[k]) for k in
           ("billAmount", "claimedAmount", "approvedAmount", "settledAmount")},
    }


flow = workflow.Flow(
    table=REIMBURSEMENT_TABLE, entity_type=REIMBURSEMENT_ENTITY,
    missing="Reimbursement claim not found", response=_response,
    relations=REIMBURSEMENT_RELATIONS)

PAGINATION = REIMBURSEMENT_PAGINATION


def list_rows(engine: Engine, user: User, request: Request, query: dict):
    # NestJS's list does not join the admission, so its number is null there.
    listed = replace(flow, relations={k: v for k, v in flow.relations.items() if k != "admission"})
    return listed.page(engine, user, request, query, PAGINATION)


def _amounts(dto_: dict) -> dict:
    bill, claimed = fixed2(dto_["billAmount"]), fixed2(dto_["claimedAmount"])
    if float(claimed) > float(bill):
        raise bad_request("Claimed amount cannot exceed the bill amount.")
    return {"billAmount": bill, "claimedAmount": claimed}


def _columns(conn: Connection, user: User, dto_: dict) -> dict:
    branch_id = resolve_branch_for_write(conn, user, dto_.get("branchId"))
    link = workflow.link_in_branch(conn, dto_["patientInsuranceLinkId"], user.tenant_id, branch_id)
    admission = workflow.admission_id(
        conn, dto_.get("admissionId"), user.tenant_id, branch_id, link["patientId"])
    return {"branchId": branch_id, "patientInsuranceLinkId": link["id"], "admissionId": admission,
            "diagnosis": dto_["diagnosis"].strip(), "treatmentDate": dto_["treatmentDate"],
            "billReference": dto_["billReference"].strip()}


def create(engine: Engine, user: User, request: Request, dto_: dict) -> dict:
    amounts = _amounts(dto_)
    with engine.begin() as conn:
        columns = _columns(conn, user, dto_)
        number = workflow.next_number(conn, flow.table, "claimNumber", user.tenant_id,
                                      columns["branchId"], "REIMB")
        return flow.create(conn, request, user, {
            "tenantId": user.tenant_id, **columns, **amounts, "claimNumber": number,
            "status": "DRAFT"})


def update(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        if entity["status"] != "DRAFT":
            raise bad_request("Only draft claims can be edited. Cancel and recreate instead.")
        amounts = _amounts(dto_)
        return flow.change(conn, request, user, entity, {**_columns(conn, user, dto_), **amounts})


def remove(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        if entity["status"] != "DRAFT":
            raise bad_request("Only draft claims can be deleted. Cancel it instead.")
        return flow.remove(conn, request, user, entity)


def submit(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        if entity["status"] != "DRAFT":
            raise bad_request("Only draft claims can be submitted.")
        return flow.change(conn, request, user, entity,
                           {"status": "SUBMITTED", "submittedAt": datetime.now(UTC)})


def decide(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        if entity["status"] != "SUBMITTED":
            raise bad_request("Only submitted claims can be decided.")
        approved = None
        if dto_["status"] != "REJECTED":
            approved = workflow.approved_amount(entity, dto_, "claimedAmount", "claimed")
        values = {"status": dto_["status"], "approvedAmount": approved,
                  "decisionAt": datetime.now(UTC)}
        remark = (dto_.get("remarks") or "").strip()
        if remark:
            values["remarks"] = append(entity["remarks"], f"{dto_['status']}: {remark}")
        return flow.change(conn, request, user, entity, values)


def settle(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        if entity["status"] not in ("APPROVED", "PARTIALLY_APPROVED"):
            raise bad_request("Only approved (or partially approved) claims can be settled.")
        settled = fixed2(dto_["settledAmount"])
        ceiling = entity["approvedAmount"]
        if float(settled) > float(entity["claimedAmount"] if ceiling is None else ceiling):
            raise bad_request("Settled amount cannot exceed the approved amount.")
        reference = dto_["settlementReference"].strip()
        values = {"status": "SETTLED", "settledAmount": settled,
                  "settlementReference": reference, "settledAt": datetime.now(UTC)}
        remark = (dto_.get("remarks") or "").strip()
        if remark:
            values["remarks"] = append(entity["remarks"], f"SETTLED: {remark}")
        result = flow.change(conn, request, user, entity, values)
        record_settled_claim(
            conn, user, "REIMBURSEMENT_CLAIM", entity["id"], entity["branchId"],
            entity["claimedAmount"], entity["approvedAmount"], settled, reference,
            remark or None)
        return result


def cancel(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        if entity["status"] in ("SETTLED", "CANCELLED"):
            raise bad_request(f"A {entity['status'].lower()} claim cannot be cancelled.")
        return flow.change(conn, request, user, entity, {"status": "CANCELLED"})
