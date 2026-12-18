"""Cashless claims: raised against the insurer for the hospital's bill."""

from dataclasses import replace
from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.core import insurance_gateway as gateway
from app.core import insurance_workflow as workflow
from app.common.guards.auth import User
from app.core.branches import resolve_branch_for_write
from app.common.filters.errors import bad_request, not_found
from app.core.insurance import fixed2, journal, num
from app.core.insurance_workflow import append, common_response, is_vidal
from app.modules.insurance_case_claims.repository import insurance_case_claims_repository as repo
from app.modules.insurance_case_claims.entity.insurance_case_claims_entity import (
    CASHLESS_ENTITY, CASHLESS_PAGINATION, CASHLESS_RELATIONS, CASHLESS_TABLE)
from app.modules.insurance_settlements.service.insurance_settlements_settlements_service import record_settled_claim


def _response(entity: dict) -> dict:
    pre_auth, discharge = entity.get("preAuthorization"), entity.get("dischargeAuthorization")
    return {
        **common_response(entity),
        **{k: entity[k] for k in
           ("preAuthorizationId", "dischargeAuthorizationId", "claimNumber", "diagnosis",
            "settlementReference", "hbpPackageId", "packageCode", "packageName", "status",
            "submittedAt", "decisionAt", "settledAt", "remarks")},
        "preAuthNumber": None if pre_auth is None else pre_auth["preAuthNumber"],
        "dischargeAuthNumber": None if discharge is None else discharge["dischargeAuthNumber"],
        "requestedAmount": num(entity["requestedAmount"]),
        "approvedAmount": num(entity["approvedAmount"]),
        "settledAmount": num(entity["settledAmount"]),
    }


flow = workflow.Flow(
    table=CASHLESS_TABLE, entity_type=CASHLESS_ENTITY, missing="Cashless claim not found",
    response=_response, relations=CASHLESS_RELATIONS)

PAGINATION = CASHLESS_PAGINATION


def list_rows(engine: Engine, user: User, request: Request, query: dict):
    # NestJS's list does not join the admission, so its number is null there.
    listed = replace(flow, relations={k: v for k, v in flow.relations.items() if k != "admission"})
    return listed.page(engine, user, request, query, PAGINATION)


def _approved_pre_auth(conn: Connection, pre_auth_id: str, tenant_id: str,
                       branch_id: str) -> dict:
    found = workflow.row_in_branch(
        conn, "pre_authorizations", pre_auth_id, tenant_id, branch_id,
        "Selected pre-authorization does not belong to this branch.")
    if found["status"] not in ("APPROVED", "PARTIALLY_APPROVED"):
        raise bad_request("Only an approved (or partially approved) pre-authorization can be"
                          " linked to a claim.")
    return found


def _columns(conn: Connection, user: User, dto_: dict) -> dict:
    branch_id = resolve_branch_for_write(conn, user, dto_.get("branchId"))
    link = workflow.link_in_branch(conn, dto_["patientInsuranceLinkId"], user.tenant_id, branch_id)
    admission = workflow.admission_id(
        conn, dto_.get("admissionId"), user.tenant_id, branch_id, link["patientId"])
    pre_auth = None
    if dto_.get("preAuthorizationId"):
        pre_auth = _approved_pre_auth(
            conn, dto_["preAuthorizationId"], user.tenant_id, branch_id)
    # A claim against a pre-auth with an HBP package must use that package.
    wanted, inherited = dto_.get("hbpPackageId"), pre_auth and pre_auth["hbpPackageId"]
    if wanted and inherited and wanted != inherited:
        raise bad_request("The claim's HBP package must match the linked pre-authorization's"
                          " package.")
    package = workflow.hbp_package(
        conn, wanted or inherited, dto_, user.tenant_id, branch_id)
    return {"branchId": branch_id, "patientInsuranceLinkId": link["id"], "admissionId": admission,
            "preAuthorizationId": None if pre_auth is None else pre_auth["id"],
            "diagnosis": dto_["diagnosis"].strip(),
            "requestedAmount": fixed2(dto_["requestedAmount"]), **package}


def _number(conn: Connection, tenant_id: str, branch_id: str) -> str:
    return workflow.next_number(conn, flow.table, "claimNumber", tenant_id, branch_id, "CASH")


def create(engine: Engine, user: User, request: Request, dto_: dict) -> dict:
    with engine.begin() as conn:
        columns = _columns(conn, user, dto_)
        return flow.create(conn, request, user, {
            "tenantId": user.tenant_id, **columns,
            "dischargeAuthorizationId": dto_.get("dischargeAuthorizationId"),
            "claimNumber": _number(conn, user.tenant_id, columns["branchId"]),
            "status": "DRAFT"})


def update(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        if entity["status"] != "DRAFT":
            raise bad_request("Only draft claims can be edited. Cancel and recreate instead.")
        return flow.change(conn, request, user, entity, _columns(conn, user, dto_))


def remove(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        if entity["status"] != "DRAFT":
            raise bad_request("Only draft claims can be deleted. Cancel it instead.")
        return flow.remove(conn, request, user, entity)


def _submit_to_vings(conn: Connection, tenant_id: str, branch_id: str, claim: dict, link: dict,
                     amount: float) -> dict:
    patient = link.get("patient") or {}
    request = {"claimNumber": claim["claimNumber"],
               "vingsPreAuthId": claim["preAuthorizationId"], "claimedAmount": num(amount),
               "patientName": patient.get("fullName") or "Policyholder",
               "policyNumber": link["policyNumberSnapshot"], "memberId": link["memberId"]}
    return gateway.vings(conn, tenant_id, branch_id, "claim",
                         {k: v for k, v in request.items() if v is not None})


def _vings_outcome(result: dict, remarks: str | None) -> dict:
    """What an approval from the VINGS desk writes on the claim."""
    note = f"[VINGS ({result['mode']})]: {result['remarks']}"
    return {"status": result["status"], "approvedAmount": fixed2(result["approvedAmount"]),
            "decisionAt": datetime.now(UTC),
            "remarks": f"{remarks}\n{note}" if remarks else note}


def submit(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        if entity["status"] != "DRAFT":
            raise bad_request("Only draft claims can be submitted.")
        link = entity["patientInsuranceLink"]
        insurer = (link or {}).get("insurer") or {}
        # PM-JAY claims go to NHA, so the link must have passed its checks first.
        if insurer.get("code") == "AYUSHMAN" and link["verificationStatus"] != "VERIFIED":
            raise bad_request(
                "The PM-JAY patient link is not verified. Record consent, complete e-KYC if"
                " required, and verify eligibility before submitting the claim.")
        values = {"submittedAt": datetime.now(UTC), "status": "SUBMITTED"}
        if is_vidal(link):
            result = _submit_to_vings(conn, user.tenant_id, entity["branchId"], entity, link,
                                      float(entity["requestedAmount"] or 0))
            values["settlementReference"] = result["vingsClaimId"]
            if result["status"] in ("APPROVED", "PARTIALLY_APPROVED"):
                values.update(_vings_outcome(result, entity["remarks"]))
        return flow.change(conn, request, user, entity, values)


def sync_status(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        link = entity["patientInsuranceLink"]
        reference = entity["settlementReference"] or ""
        if not (is_vidal(link) or reference.startswith("VINGS-")):
            raise bad_request("Direct status synchronization is only available for claims linked"
                              " to Vidal Health (VINGS).")
        result = gateway.vings(conn, user.tenant_id, entity["branchId"], "status", {
            k: v for k, v in {
                "vingsReferenceId": reference or entity["claimNumber"], "trackingType": "CLAIM",
                "claimNumber": entity["claimNumber"],
                "memberId": (link or {}).get("memberId")}.items() if v is not None})
        values = {}
        if result["status"] in ("APPROVED", "PARTIALLY_APPROVED"):
            values = {"status": result["status"], "decisionAt": datetime.now(UTC)}
            if result.get("approvedAmount") is not None:
                values["approvedAmount"] = fixed2(result["approvedAmount"])
        elif result["status"] == "REJECTED":
            values = {"status": "REJECTED", "decisionAt": datetime.now(UTC)}
        values["remarks"] = append(
            entity["remarks"], f"[Status Synced ({result['mode']})]: {result['remarks']}")
        return flow.change(conn, request, user, entity, values)


def decide(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        if entity["status"] != "SUBMITTED":
            raise bad_request("Only submitted claims can be decided.")
        values = {"status": dto_["status"],
                  "approvedAmount": workflow.approved_amount(
                      entity, dto_, "requestedAmount", "requested"),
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
        if float(settled) > float(entity["requestedAmount"] if ceiling is None else ceiling):
            raise bad_request("Settled amount cannot exceed the approved amount.")
        reference = dto_["settlementReference"].strip()
        values = {"status": "SETTLED", "settledAmount": settled,
                  "settlementReference": reference, "settledAt": datetime.now(UTC)}
        remark = (dto_.get("remarks") or "").strip()
        if remark:
            values["remarks"] = append(entity["remarks"], f"SETTLED: {remark}")
        result = flow.change(conn, request, user, entity, values)
        # Same transaction: a SETTLED claim always has its settlement record.
        record_settled_claim(
            conn, user, "CASHLESS_CLAIM", entity["id"], entity["branchId"],
            entity["requestedAmount"], entity["approvedAmount"], settled, reference,
            remark or None)
        return result


def cancel(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        if entity["status"] in ("SETTLED", "CANCELLED"):
            raise bad_request(f"A {entity['status'].lower()} claim cannot be cancelled.")
        return flow.change(conn, request, user, entity, {"status": "CANCELLED"})


def from_discharge(engine: Engine, user: User, request: Request, discharge_id: str) -> dict:
    """A claim generated from an approved discharge authorisation; one per authorisation."""
    with engine.begin() as conn:
        discharge = repo.load_row(conn, "discharge_authorizations", discharge_id, user.tenant_id)
        if discharge is None:
            raise not_found("Discharge authorization not found")
        if discharge["status"] not in ("APPROVED", "PARTIALLY_APPROVED"):
            raise bad_request("Only approved or partially approved discharge authorizations can"
                              " generate a cashless claim.")
        existing = repo.claim_id_for_discharge(conn, discharge["id"], user.tenant_id)
        if existing:
            entity = repo.attach_relations(conn, repo.load_row(conn, flow.table, existing),
                                          flow.relations)
            return flow.out(_response(entity))

        branch_id = resolve_branch_for_write(conn, user, discharge["branchId"])
        repo.attach_relations(conn, discharge, {
            "patientInsuranceLink": workflow.LINK_RELATION,
            "preAuthorization": ("preAuthorizationId", "pre_authorizations", None)})
        pre_auth = discharge["preAuthorization"] or {}
        amount = float(discharge["approvedAmount"] or discharge["requestedAmount"])
        remarks = (f"Generated from Discharge Authorization {discharge['dischargeAuthNumber']}."
                   f" Bill Ref: {discharge['billReference'] or 'N/A'}")
        row_id = repo.insert_row(conn, flow.table, {
            "tenantId": user.tenant_id, "branchId": branch_id,
            "patientInsuranceLinkId": discharge["patientInsuranceLinkId"],
            "preAuthorizationId": discharge["preAuthorizationId"],
            "dischargeAuthorizationId": discharge["id"],
            "claimNumber": _number(conn, user.tenant_id, branch_id),
            "diagnosis": pre_auth.get("diagnosis") or discharge["surgeryDetails"]
            or discharge["dischargeSummary"] or "Discharge authorization final cashless claim",
            "requestedAmount": fixed2(amount), "packageCode": pre_auth.get("packageCode"),
            "packageName": pre_auth.get("packageName"),
            "hbpPackageId": pre_auth.get("hbpPackageId"), "status": "DRAFT",
            "remarks": remarks})

        link = discharge["patientInsuranceLink"]
        if is_vidal(link):
            try:
                with conn.begin_nested():
                    claim = repo.load_row(conn, flow.table, row_id)
                    result = _submit_to_vings(
                        conn, user.tenant_id, branch_id, claim, link, amount)
                    values = {"submittedAt": datetime.now(UTC),
                              "settlementReference": result["vingsClaimId"]}
                    if result["status"] in ("APPROVED", "PARTIALLY_APPROVED"):
                        values.update(_vings_outcome(result, remarks))
                    repo.save_row(conn, user, flow.table, row_id, values)
            except Exception:  # the draft is kept when the gateway call fails
                pass

        hydrated = flow.find(conn, user, row_id)
        journal(conn, request, user, "CREATE", flow.entity_type, row_id, None, hydrated)
        return flow.out(_response(hydrated))
