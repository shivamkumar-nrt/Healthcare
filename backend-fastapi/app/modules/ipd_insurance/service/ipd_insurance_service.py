"""The insurance tab on an admission. Port of ipd-insurance.service.ts.

Owns no insurance data: it reads the insurance module's tables and raises a pre-authorisation
through that module's own service.
"""

from datetime import UTC

from fastapi import Request

from app.core import ipd_second as db
from app.common.filters.errors import bad_request
from app.common.guards.auth import User
from app.common.interceptors.response import iso_utc
from app.modules.ipd_billing.service import ipd_billing_service as billing
from app.modules.ipd_insurance.repository import ipd_insurance_repository as repo
from app.modules.ipd_insurance.service import ipd_insurance_arithmetic_service as arithmetic
from app.modules.ipd_insurance.entity.ipd_insurance_entity import DOCUMENTS


def _engine(request: Request):
    return request.app.state.engine


def _instant(value):
    if value and value.tzinfo:
        value = value.astimezone(UTC)
    return iso_utc(value)


def _optional(value):
    return None if value is None else db.num(value)


def _policy_link(conn, admission_id: str, tenant: str) -> dict | None:
    return repo.policy_link(conn, admission_id, tenant)


def position(request: Request, user: User, admission_id: str) -> dict:
    tenant = user.tenant_id
    with _engine(request).connect() as conn:
        admission = db.admission_in_branch(conn, user, admission_id)
        link = _policy_link(conn, admission["id"], tenant)
        found = {table: repo.documents(conn, table, admission["id"], tenant)
                 for table, *_ in DOCUMENTS}
    summary = billing.summary(request, user, admission["id"])

    documents, amounts = [], {}
    for table, kind, reference, requested, settles in DOCUMENTS:
        amounts[kind] = []
        for r in found[table]:
            item = {"status": r["status"], "requestedAmount": db.num(r[requested]),
                    "approvedAmount": _optional(r["approvedAmount"]),
                    "settledAmount": _optional(r["settledAmount"]) if settles else None}
            amounts[kind].append(item)
            documents.append({
                "id": str(r["id"]), "kind": kind, "reference": r[reference], **item,
                "submittedAt": _instant(r["submittedAt"]),
                "decisionAt": _instant(r["decisionAt"]), "remarks": r["remarks"]})

    pre_auths = arithmetic.coverage_position(amounts["pre-authorization"])
    # Reimbursement is the patient claiming back what they paid, so it is not cover.
    claims = arithmetic.coverage_position(amounts["cashless-claim"])
    liability = arithmetic.liability_split(
        summary["chargesTotal"], max(pre_auths["approved"], claims["approved"]),
        claims["settled"], summary["depositBalance"])
    return {
        "admissionId": admission["id"], "admissionNumber": admission["admissionNumber"],
        "policy": {
            "id": str(link["id"]),
            "insurerName": "Insurer" if link["insurer"] is None else link["insurer"],
            "tpaName": link["tpa"], "memberId": link["memberId"],
            "policyNumber": link["policyNumberSnapshot"],
            "claimTypeName": "Claim" if link["claim_type"] is None else link["claim_type"],
            "verificationStatus": link["verificationStatus"]} if link else None,
        "documents": documents, "preAuthorizations": pre_auths, "claims": claims,
        "liability": liability,
        "dischargeReadiness": arithmetic.discharge_readiness(
            link is not None, amounts["pre-authorization"], amounts["cashless-claim"],
            amounts["discharge-authorization"], liability["aboveApproved"])}


def _attach(conn, link_id: str, admission_id: str | None) -> None:
    repo.attach(conn, link_id, admission_id)


def set_policy(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    tenant, wanted = user.tenant_id, dto.get("patientInsuranceLinkId")

    def journal(conn, old, new):
        db.audit(conn, request, user, "UPDATE", "ipd_admission_insurance", admission["id"],
                 {"patientInsuranceLinkId": new}, {"patientInsuranceLinkId": old})

    with _engine(request).begin() as conn:
        admission = db.admission_in_branch(conn, user, admission_id)
        current = _policy_link(conn, admission["id"], tenant)
        current_id = str(current["id"]) if current else None
        if not wanted:
            if current:
                _attach(conn, current_id, None)
                journal(conn, current_id, None)
        else:
            link = repo.find_link(conn, wanted, tenant)
            if not link:
                raise bad_request("Insurance link not found for this tenant.")
            if str(link["patientId"]) != admission["patientId"]:
                raise bad_request(
                    "That policy belongs to a different patient than this admission.")
            if link["admissionId"] and str(link["admissionId"]) != admission["id"]:
                raise bad_request("That policy is already attached to another admission.")
            if current and current_id != str(link["id"]):
                raise bad_request("This admission is already on a policy. Detach it before"
                                  " attaching another.")
            _attach(conn, str(link["id"]), admission["id"])
            journal(conn, current_id, str(link["id"]))
    return position(request, user, admission["id"])


def raise_pre_authorization(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    # Imported here so this module loads without the insurance one.
    from app.modules.insurance_authorizations.service.insurance_authorizations_service import preauth

    with _engine(request).connect() as conn:
        admission = db.admission_in_branch(conn, user, admission_id)
        link = _policy_link(conn, admission["id"], user.tenant_id)
    if not link:
        raise bad_request("Put this admission on a policy before raising a pre-authorisation.")
    values = {
        "branchId": admission["branchId"], "patientInsuranceLinkId": str(link["id"]),
        "admissionId": admission["id"],
        "diagnosis": (dto.get("diagnosis") or "").strip() or admission["provisionalDiagnosis"],
        "procedure": dto["procedure"], "requestedAmount": dto["estimatedAmount"]}
    if dto.get("hbpPackageId"):
        values["hbpPackageId"] = dto["hbpPackageId"]
    preauth.create(_engine(request), user, request, values)
    return position(request, user, admission["id"])
