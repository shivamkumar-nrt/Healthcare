"""Pre-authorisation requests: draft, submit, decide, query, enhance, sync, cancel."""

from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy.engine import Engine

from app.core import insurance_workflow as workflow
from app.common.guards.auth import User
from app.core.branches import resolve_branch_for_write
from app.common.filters.errors import bad_request
from app.core.insurance import fixed2, num
from app.core.insurance_workflow import append, common_response, is_vidal, link_value
from app.modules.insurance_authorizations.entity.insurance_authorizations_entity import (
    PRE_AUTH_NON_TERMINAL,
    PRE_AUTH_PAGINATION,
    PRE_AUTH_TABLE,
)
from app.modules.insurance_authorizations.service.insurance_authorizations_common_service import cancellable, decision, vings


def _response(entity: dict) -> dict:
    return {
        **common_response(entity),
        **{k: entity[k] for k in
           ("preAuthNumber", "diagnosis", "procedure", "externalReference", "hbpPackageId",
            "packageCode", "packageName", "status", "submittedAt", "decisionAt", "remarks")},
        "requestedAmount": num(entity["requestedAmount"]),
        "approvedAmount": num(entity["approvedAmount"]),
    }


flow = workflow.Flow(
    table=PRE_AUTH_TABLE, entity_type="pre_authorization",
    missing="Pre-authorization not found", response=_response,
    relations={"admission": ("admissionId", "ipd_admissions", None),
               "branch": ("branchId", "branches", None),
               "patientInsuranceLink": workflow.LINK_RELATION})


def list_rows(engine: Engine, user: User, request: Request, query: dict):
    return flow.page(engine, user, request, query, PRE_AUTH_PAGINATION)


def _columns(conn, user: User, dto_: dict) -> dict:
    branch_id = resolve_branch_for_write(conn, user, dto_.get("branchId"))
    link = workflow.link_in_branch(conn, dto_["patientInsuranceLinkId"], user.tenant_id, branch_id)
    admission = workflow.admission_id(
        conn, dto_.get("admissionId"), user.tenant_id, branch_id, link["patientId"])
    package = workflow.hbp_package(
        conn, dto_.get("hbpPackageId"), dto_, user.tenant_id, branch_id)
    return {"branchId": branch_id, "patientInsuranceLinkId": link["id"], "admissionId": admission,
            "diagnosis": dto_["diagnosis"].strip(), "procedure": dto_["procedure"].strip(),
            "requestedAmount": fixed2(dto_["requestedAmount"]), **package}


def create(engine: Engine, user: User, request: Request, dto_: dict) -> dict:
    with engine.begin() as conn:
        columns = _columns(conn, user, dto_)
        number = workflow.next_number(conn, flow.table, "preAuthNumber", user.tenant_id,
                                      columns["branchId"], "PA")
        return flow.create(conn, request, user, {
            "tenantId": user.tenant_id, **columns, "preAuthNumber": number, "status": "DRAFT"})


def update(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        if entity["status"] != "DRAFT":
            raise bad_request("Only draft pre-authorizations can be edited. Cancel and recreate"
                              " instead.")
        return flow.change(conn, request, user, entity, _columns(conn, user, dto_))


def remove(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        if entity["status"] != "DRAFT":
            raise bad_request("Only draft pre-authorizations can be deleted. Cancel it instead.")
        return flow.remove(conn, request, user, entity)


def submit(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        if entity["status"] != "DRAFT":
            raise bad_request("Only draft pre-authorizations can be submitted.")
        link = entity["patientInsuranceLink"]
        if (link_value(entity, "insurer", "code") == "AYUSHMAN"
                and link["verificationStatus"] != "VERIFIED"):
            raise bad_request(
                "The PM-JAY patient link is not verified. Record consent, complete e-KYC if"
                " required, and verify eligibility before submitting.")
        if not is_vidal(link):
            return flow.change(conn, request, user, entity,
                               {"status": "SUBMITTED", "submittedAt": datetime.now(UTC)})
        result = vings(conn, entity, "pre_auth", {
            "patientInsuranceLinkId": link["id"], "memberId": link["memberId"],
            "policyNumber": link["policyNumberSnapshot"] or "",
            "patientName": link_value(entity, "patient", "fullName") or "Patient",
            "admissionType": "PLANNED", "provisionalDiagnosis": entity["diagnosis"],
            "packageCode": entity["packageCode"] or None,
            "estimatedAmount": num(entity["requestedAmount"])})
        values = {"externalReference": result["vingsPreAuthId"],
                  "submittedAt": result.get("submittedAt") or datetime.now(UTC)}
        label = f"VINGS ({result['mode']})"
        if result["status"] == "APPROVED":
            values.update(status="APPROVED", approvedAmount=fixed2(result["approvedAmount"]),
                          decisionAt=datetime.now(UTC))
        elif result["status"] == "QUERY_RAISED":
            values["status"] = "QUERY"
            label += " Query"
        else:
            values["status"] = "SUBMITTED"
        values["remarks"] = append(entity["remarks"], f"{label}: {result['remarks']}")
        return flow.change(conn, request, user, entity, values)


def decide(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        return flow.change(conn, request, user, entity,
                           decision(entity, dto_, "pre-authorizations"))


def respond_to_query(engine: Engine, user: User, request: Request, row_id: str,
                     dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        if entity["status"] != "QUERY":
            raise bad_request("Only pre-authorizations with an open query can be responded to.")
        reply = dto_["response"].strip()
        line = f"Response: {reply}"
        if is_vidal(entity["patientInsuranceLink"], code_too=False):
            reference = entity["externalReference"] or entity["preAuthNumber"]
            result = vings(conn, entity, "query_reply", {
                "vingsPreAuthId": reference or "", "queryId": reference, "replyText": reply})
            line += f"\n\nVINGS ({result['mode']}): {result['remarks']}"
        return flow.change(conn, request, user, entity, {
            "status": "UNDER_REVIEW", "remarks": append(entity["remarks"], line)})


def enhance(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        if entity["status"] not in ("APPROVED", "PARTIALLY_APPROVED"):
            raise bad_request("Only approved or partially approved pre-authorizations can be"
                              " enhanced.")
        current = float(entity["approvedAmount"] or 0)
        additional = float(dto_["additionalAmount"])
        requested = float(entity["requestedAmount"] or 0) + additional
        reason, notes = dto_["reason"].strip(), dto_.get("clinicalNotes")
        line = f"[Enhancement Request: +INR {num(additional)}]: {reason}"
        values = {"requestedAmount": fixed2(requested)}
        if is_vidal(entity["patientInsuranceLink"], code_too=False):
            result = vings(conn, entity, "enhance", {
                "vingsPreAuthId": entity["externalReference"] or entity["preAuthNumber"] or "",
                "currentApprovedAmount": num(current), "additionalAmount": num(additional),
                "revisedEstimatedAmount": num(requested), "enhancementReason": reason,
                "clinicalNotes": None if notes is None else notes.strip()})
            values["approvedAmount"] = fixed2(result["newApprovedAmount"])
            if result["status"] == "UNDER_REVIEW":
                values["status"] = "UNDER_REVIEW"
            line += f"\n\nVINGS ({result['mode']}): {result['remarks']}"
        else:
            values["status"] = "UNDER_REVIEW"
        values["remarks"] = append(entity["remarks"], line)
        return flow.change(conn, request, user, entity, values)


def sync_status(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        if not is_vidal(entity["patientInsuranceLink"], code_too=False):
            raise bad_request("Direct status synchronization is only available for Vidal Health"
                              " (VINGS) integrations.")
        reference = entity["externalReference"] or entity["preAuthNumber"]
        if not reference:
            raise bad_request("This pre-authorization does not have a VINGS reference number to"
                              " query.")
        result = vings(conn, entity, "status", {
            "vingsReferenceId": reference, "trackingType": "PRE_AUTH",
            "memberId": link_value(entity, "memberId")})
        values = {"status": result["status"]}
        if result.get("approvedAmount") is not None:
            values["approvedAmount"] = fixed2(result["approvedAmount"])
        if result["status"] in ("APPROVED", "REJECTED"):
            values["decisionAt"] = datetime.now(UTC)
        values["remarks"] = append(
            entity["remarks"], f"[Status Synced ({result['mode']})]: {result['remarks']}")
        return flow.change(conn, request, user, entity, values)


def cancel(engine: Engine, user: User, request: Request, row_id: str, reason: str | None) -> dict:
    with engine.begin() as conn:
        entity = flow.find(conn, user, row_id)
        cancellable(entity, PRE_AUTH_NON_TERMINAL, "pre-authorization")
        link = entity["patientInsuranceLink"]
        reference = entity["externalReference"] or entity["preAuthNumber"]
        values = {"status": "CANCELLED"}
        if is_vidal(link) and reference:
            result = vings(conn, entity, "cancel", {
                "vingsPreAuthId": reference,
                "cancellationReason": reason or "Pre-authorization cancelled by hospital authority",
                "memberId": link["memberId"],
                "policyNumber": link["policyNumberSnapshot"] or None,
                # The mock reads it even when nothing was approved yet.
                "approvedAmount": num(entity["approvedAmount"])
                if entity["approvedAmount"] else 0})
            values["remarks"] = append(entity["remarks"], (
                f"[VINGS Cancellation Synced ({result['mode']})]: Ref:"
                f" {result['cancellationReferenceNumber']}. Unblocked: INR"
                f" {result['unblockedAmount']}. {result['remarks']}"))
        elif reason:
            values["remarks"] = append(entity["remarks"], f"[Cancellation Reason]: {reason}")
        return flow.change(conn, request, user, entity, values)
