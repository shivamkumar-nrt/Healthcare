"""Discharge (final) authorisations: the bill the insurer is asked to cover."""

from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy.engine import Engine

from app.core import insurance_workflow as workflow
from app.common.guards.auth import User
from app.core.branches import assert_branch_allowed, resolve_branch_for_write
from app.common.filters.errors import bad_request, not_found
from app.core.insurance import clean, fixed2, load, num
from app.core.insurance_gateway import js_round
from app.core.insurance_workflow import append, common_response, is_vidal
from app.modules.insurance_authorizations.repository import insurance_authorizations_repository as repo
from app.modules.insurance_authorizations.entity.insurance_authorizations_entity import (
    DISCHARGE_NON_TERMINAL,
    DISCHARGE_PAGINATION,
    DISCHARGE_TABLE,
)
from app.modules.insurance_authorizations.service.insurance_authorizations_common_service import cancellable, decision, vings


def _response(entity: dict) -> dict:
    requested = float(entity["requestedAmount"])
    approved = num(entity["approvedAmount"])
    pre_auth = entity.get("preAuthorization")
    # What the patient will owe only means something once the insurer has decided.
    payable = (None if approved is None
               else num(js_round(max(0, requested - approved) * 100) / 100))
    return {
        **common_response(entity),
        **{k: entity[k] for k in
           ("preAuthorizationId", "dischargeAuthNumber", "billReference", "surgeryDetails",
            "dischargeSummary", "externalReference", "status", "submittedAt", "decisionAt",
            "remarks")},
        "preAuthNumber": None if pre_auth is None else pre_auth["preAuthNumber"],
        "requestedAmount": num(entity["requestedAmount"]), "approvedAmount": approved,
        "patientPayableAmount": payable,
    }


flow = workflow.Flow(
    table=DISCHARGE_TABLE, entity_type="discharge_authorization",
    missing="Discharge authorization not found", response=_response,
    relations={"admission": ("admissionId", "ipd_admissions", None),
               "branch": ("branchId", "branches", None),
               "patientInsuranceLink": workflow.LINK_RELATION,
               "preAuthorization": ("preAuthorizationId", "pre_authorizations", None)})


def list_rows(engine: Engine, user: User, request: Request, query: dict):
    return flow.page(engine, user, request, query, DISCHARGE_PAGINATION)


def patient_invoices(engine: Engine, user: User, link_id: str) -> list[dict]:
    """The linked patient's real invoices, for Bill Reference to be picked from."""
    with engine.connect() as conn:
        link = load(conn, "patient_insurance_links", link_id, user.tenant_id)
        if link is None:
            raise not_found("Patient insurance link not found")
        assert_branch_allowed(conn, user, link["branchId"])
        rows = repo.patient_invoices(conn, user.tenant_id, link["patientId"])
    return [{"id": str(r["id"]), "invoiceNumber": r["invoiceNumber"], "total": num(r["total"]),
             "status": r["status"]} for r in rows if r["status"] != "cancelled"]


def _columns(conn, user: User, dto_: dict) -> dict:
    branch_id = resolve_branch_for_write(conn, user, dto_.get("branchId"))
    link = workflow.link_in_branch(conn, dto_["patientInsuranceLinkId"], user.tenant_id, branch_id)
    admission = workflow.admission_id(
        conn, dto_.get("admissionId"), user.tenant_id, branch_id, link["patientId"])
    pre_auth = workflow.row_in_branch(
        conn, "pre_authorizations", dto_["preAuthorizationId"], user.tenant_id, branch_id,
        "Selected pre-authorization does not belong to this branch.")
    if pre_auth["status"] not in ("APPROVED", "PARTIALLY_APPROVED"):
        raise bad_request("Only an approved (or partially approved) pre-authorization can be"
                          " finalized with a discharge authorization.")
    bill = clean(dto_.get("billReference"))
    if bill and not repo.invoice_exists(conn, user.tenant_id, link["patientId"], bill):
        raise bad_request("Bill Reference must be an existing invoice number for this patient —"
                          " pick one from the list instead of typing it.")
    return {"branchId": branch_id, "patientInsuranceLinkId": link["id"], "admissionId": admission,
            "preAuthorizationId": pre_auth["id"], "billReference": bill,
            "surgeryDetails": clean(dto_.get("surgeryDetails")),
            "dischargeSummary": clean(dto_.get("dischargeSummary")),
            "requestedAmount": fixed2(dto_["requestedAmount"])}


def create(engine: Engine, user: User, request: Request, dto_: dict) -> dict:
    with engine.begin() as conn:
        columns = _columns(conn, user, dto_)
        number = workflow.next_number(conn, flow.table, "dischargeAuthNumber", user.tenant_id,
                                      columns["branchId"], "DA")
        return flow.create(conn, request, user, {
            "tenantId": user.tenant_id, **columns, "dischargeAuthNumber": number,
            "status": "DRAFT"})


def update(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        if entity["status"] != "DRAFT":
            raise bad_request("Only draft discharge authorizations can be edited. Cancel and"
                              " recreate instead.")
        return flow.change(conn, request, user, entity, _columns(conn, user, dto_))


def remove(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        if entity["status"] != "DRAFT":
            raise bad_request("Only draft discharge authorizations can be deleted. Cancel it"
                              " instead.")
        return flow.remove(conn, request, user, entity)


def _pre_auth_reference(entity: dict) -> str:
    pre_auth = entity.get("preAuthorization") or {}
    return pre_auth.get("externalReference") or pre_auth.get("preAuthNumber") or ""


def submit(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        if entity["status"] != "DRAFT":
            raise bad_request("Only draft discharge authorizations can be submitted.")
        if not is_vidal(entity["patientInsuranceLink"]):
            return flow.change(conn, request, user, entity,
                               {"status": "SUBMITTED", "submittedAt": datetime.now(UTC)})
        result = vings(conn, entity, "discharge", {
            "vingsPreAuthId": _pre_auth_reference(entity),
            "finalBillAmount": num(entity["requestedAmount"]),
            "dischargeDate": datetime.now(UTC).date().isoformat(),
            "dischargeSummary": entity["dischargeSummary"] or entity["surgeryDetails"]
            or "Discharge summary recorded."})
        values = {"externalReference": result["vingsDischargeAuthId"],
                  "submittedAt": datetime.now(UTC),
                  "decisionAt": result.get("authorizedAt") or datetime.now(UTC),
                  "remarks": append(entity["remarks"],
                                    f"VINGS ({result['mode']}): {result['remarks']}")}
        if result["status"] in ("APPROVED", "PARTIALLY_APPROVED"):
            values.update(status=result["status"],
                          approvedAmount=fixed2(result["finalApprovedAmount"]))
        else:
            values["status"] = "REJECTED"
        return flow.change(conn, request, user, entity, values)


def decide(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        return flow.change(conn, request, user, entity,
                           decision(entity, dto_, "discharge authorizations"))


def respond_to_query(engine: Engine, user: User, request: Request, row_id: str,
                     dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        if entity["status"] != "QUERY":
            raise bad_request("Only discharge authorizations with an open query can be responded"
                              " to.")
        reply = dto_["response"].strip()
        line = f"Response: {reply}"
        if is_vidal(entity["patientInsuranceLink"]):
            result = vings(conn, entity, "query_reply", {
                "vingsPreAuthId": _pre_auth_reference(entity),
                "queryId": entity["externalReference"] or entity["dischargeAuthNumber"],
                "replyText": reply})
            line += f"\n\nVINGS ({result['mode']}): {result['remarks']}"
        return flow.change(conn, request, user, entity, {
            "status": "UNDER_REVIEW", "remarks": append(entity["remarks"], line)})


def cancel(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        cancellable(entity, DISCHARGE_NON_TERMINAL, "discharge authorization")
        return flow.change(conn, request, user, entity, {"status": "CANCELLED"})
