"""Company sponsors and what they owe. Port of ipd-corporate.service.ts and ipd-corporate.ts."""

import re

from fastapi import Request
from sqlalchemy.exc import IntegrityError

from app.core import ipd_second as db
from app.common.guards.auth import User
from app.core.branches import allowed_branch_ids
from app.common.filters.errors import not_found
from app.core.jsnum import local_iso
from app.common.interceptors.response import iso_utc
from app.modules.appointments.repository import appointments_repository as records
from app.modules.ipd_billing.service.ipd_billing_money_service import days_overdue
from app.modules.ipd_corporate.repository import ipd_corporate_repository as repo
from app.modules.ipd_corporate.entity.ipd_corporate_entity import GSTIN


def _engine(request: Request):
    return request.app.state.engine


def _clean(value: str | None) -> str | None:
    return (value or "").strip() or None


def _round2(value) -> float | int:
    return db.num(round(float(value or 0) + 0.0, 2))


def terms_problem(code: str, name: str, gstin: str | None) -> str | None:
    code = code.strip()
    if not 2 <= len(code) <= 30:
        return "The code needs 2 to 30 characters"
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]*", code):
        return "The code can hold letters, numbers, - and _ only"
    if len(name.strip()) < 3:
        return "The company name needs at least 3 characters"
    if gstin and not re.fullmatch(GSTIN, gstin.strip().upper()):
        return "The GSTIN is not in the right format"
    return None


def _company_dtos(conn, tenant: str, found: list[dict]) -> list:
    if not found:
        return []
    ids = [str(r["id"]) for r in found]
    used = {str(r["corporateId"]): r["n"] for r in repo.count_uses(conn, tenant, ids)}
    owed = {str(r["corporateId"]): r["due"] for r in repo.sum_owed(conn, tenant, ids)}
    return [{
        "id": str(r["id"]),
        **{k: r[k] for k in ("code", "name", "gstin", "billingAddress", "contactName",
                             "contactEmail", "contactPhone", "creditDays", "isActive")},
        "timesUsed": used.get(str(r["id"]), 0),
        "outstanding": max(0, _round2(owed.get(str(r["id"])))),
    } for r in found]


def list_companies(request: Request, user: User, include_all: bool) -> list:
    with _engine(request).connect() as conn:
        found = repo.find_companies(conn, user.tenant_id, include_all)
        return _company_dtos(conn, user.tenant_id, found)


def _company(conn, tenant: str, company_id: str) -> dict:
    found = repo.find_company(conn, tenant, company_id)
    if not found:
        raise not_found("Company not found")
    for key in ("id", "tenantId", "createdByUserId", "updatedByUserId"):
        found[key] = str(found[key]) if found[key] else None
    return found


def upsert(request: Request, user: User, dto: dict) -> dict:
    credit = dto.get("creditDays")
    credit = 30 if credit is None else credit
    problem = terms_problem(dto["code"], dto["name"], dto.get("gstin"))
    if problem:
        raise db.unprocessable(problem)
    tenant, company_id = user.tenant_id, dto.get("id")
    values = {
        "code": dto["code"].strip().upper(), "name": dto["name"].strip(),
        "gstin": (dto.get("gstin") or "").strip().upper() or None,
        "billingAddress": _clean(dto.get("billingAddress")),
        "contactName": _clean(dto.get("contactName")),
        "contactEmail": (dto.get("contactEmail") or "").strip().lower() or None,
        "contactPhone": _clean(dto.get("contactPhone")), "creditDays": int(credit),
        "updatedByUserId": user.id,
    }
    if "isActive" in dto:
        values["isActive"] = dto["isActive"]
    try:
        with _engine(request).begin() as conn:
            if company_id:
                found = _company(conn, tenant, company_id)
                repo.save_company(conn, found, values)
                saved = found["id"]
            else:
                saved = repo.insert_company(conn, {
                    "tenantId": tenant, "createdByUserId": user.id, "isActive": True, **values})
    except IntegrityError as error:
        if getattr(error.orig, "pgcode", None) == "23505":
            raise db.conflict("Another company already uses this code") from None
        raise
    with _engine(request).begin() as conn:
        row = _company(conn, tenant, saved)
        db.audit(conn, request, user, "UPDATE" if company_id else "CREATE", "ipd_corporate",
                 saved, {"code": row["code"], "name": row["name"], "creditDays": row["creditDays"],
                         "isActive": row["isActive"]})
        return _company_dtos(conn, tenant, [row])[0]


def retire(request: Request, user: User, company_id: str) -> dict:
    with _engine(request).begin() as conn:
        found = _company(conn, user.tenant_id, company_id)
        row = repo.save_company(conn, found,
                                {"isActive": False, "updatedByUserId": user.id})
        db.audit(conn, request, user, "UPDATE", "ipd_corporate", company_id, {"isActive": False})
        return _company_dtos(conn, user.tenant_id, [row])[0]


def _final_bill(conn, tenant: str, admission_id: str) -> str | None:
    return repo.final_bill(conn, tenant, admission_id)


def _sponsor(row: dict, names: dict) -> dict:
    removed = row["removedByUserId"]
    return {
        "id": str(row["id"]), "corporateId": str(row["corporateId"]),
        **{k: row[k] for k in ("corporateName", "corporateGstin", "billingAddress", "creditDays",
                               "employeeId", "employeeName", "relation", "authorisationRef")},
        "coverLimit": None if row["coverLimit"] is None else db.num(row["coverLimit"]),
        "status": row["status"],
        "linkedByName": names.get(str(row["linkedByUserId"]), "Staff"),
        "linkedAt": iso_utc(row["linkedAt"]),
        "removedByName": names.get(str(removed), "Staff") if removed else None,
        "removedAt": iso_utc(row["removedAt"]), "removeReason": row["removeReason"],
    }


def _state(conn, tenant: str, admission_id: str) -> dict:
    sponsors = repo.find_sponsors(conn, tenant, admission_id)
    final = _final_bill(conn, tenant, admission_id)
    money = repo.sponsor_money(conn, tenant, admission_id)
    names = db.staff_names(conn, [s[k] for s in sponsors
                                  for k in ("linkedByUserId", "removedByUserId")])
    active = next((s for s in sponsors if s["status"] == "Active"), None)
    billed = 0
    if active:
        billed = _round2(next((m["share"] for m in money
                               if str(m["sponsorshipId"]) == str(active["id"])), 0))
    due = _round2(sum(max(0.0, float(m["share"] or 0) - float(m["paid"])) for m in money))
    reason = (f"The final bill {final} has been issued. Cancel it to change who pays."
              if final else None)
    left = None
    if active and active["coverLimit"] is not None:
        left = max(0, _round2(float(active["coverLimit"]) - billed))
    return {
        "active": _sponsor(active, names) if active else None,
        "billedToCompany": billed, "limitLeft": left, "companyDue": due,
        "canChange": reason is None, "lockedReason": reason,
        "history": [_sponsor(s, names) for s in sponsors if s["status"] != "Active"],
    }


def for_admission(request: Request, user: User, admission_id: str) -> dict:
    with _engine(request).connect() as conn:
        admission = db.admission_in_branch(conn, user, admission_id)
        return _state(conn, user.tenant_id, admission["id"])


def _lock(conn, admission_id: str) -> None:
    repo.lock_admission(conn, admission_id)


def _sponsor_problem(dto: dict) -> str | None:
    if not dto["employeeId"].strip():
        return "Enter the employee id"
    if dto["relation"] != "Self" and not (dto.get("employeeName") or "").strip():
        return "Enter the employee’s name: the patient is a dependant"
    return None


def link(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    tenant = user.tenant_id
    with _engine(request).connect() as conn:
        admission = db.admission_in_branch(conn, user, admission_id)
        problem = _sponsor_problem(dto)
        if problem:
            raise db.unprocessable(problem)
        company = _company(conn, tenant, dto["corporateId"])
    if not company["isActive"]:
        raise db.conflict(f"{company['name']} is retired and cannot sponsor new stays")
    relation, limit = dto["relation"], dto.get("coverLimit")
    try:
        with _engine(request).begin() as conn:
            _lock(conn, admission["id"])
            final = _final_bill(conn, tenant, admission["id"])
            if final:
                raise db.conflict(
                    f"The final bill {final} has been issued. Cancel it to add a company.")
            current = repo.find_active_sponsor_name(conn, tenant, admission["id"])
            if current:
                raise db.conflict(
                    f"{current['corporateName']} already sponsors this stay. Remove it first.")
            employee_name = dto.get("employeeName")
            created = repo.insert_sponsor(conn, {
                "tenantId": tenant, "branchId": admission["branchId"],
                "admissionId": admission["id"], "patientId": admission["patientId"],
                "corporateId": company["id"], "corporateName": company["name"],
                "corporateGstin": company["gstin"], "billingAddress": company["billingAddress"],
                "creditDays": company["creditDays"], "employeeId": dto["employeeId"].strip(),
                "employeeName": None if relation == "Self" or employee_name is None
                else employee_name.strip(),
                "relation": relation, "authorisationRef": _clean(dto.get("authorisationRef")),
                "coverLimit": limit, "status": "Active", "linkedByUserId": user.id,
                "linkedAt": db.utc_now()})
            repo.set_payment_corporate(conn, admission["id"], tenant)
            db.audit(conn, request, user, "CREATE", "ipd_admission_corporate", created, {
                "admissionId": admission["id"], "corporateId": company["id"],
                "employeeId": dto["employeeId"].strip(), "relation": relation,
                "coverLimit": limit})
    except IntegrityError as error:
        if getattr(error.orig, "pgcode", None) == "23505":
            raise db.conflict("A company already sponsors this stay") from None
        raise
    return for_admission(request, user, admission["id"])


def unlink(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    tenant = user.tenant_id
    with _engine(request).connect() as conn:
        admission = db.admission_in_branch(conn, user, admission_id)
    reason = dto["reason"].strip()
    if len(reason) < 5:
        raise db.unprocessable("Give a reason of at least 5 characters")
    with _engine(request).begin() as conn:
        _lock(conn, admission["id"])
        active = repo.find_active_sponsor_id(conn, tenant, admission["id"])
        if not active:
            raise not_found("No company sponsors this stay")
        final = _final_bill(conn, tenant, admission["id"])
        if final:
            raise db.conflict(
                f"The final bill {final} has been issued. Cancel it to remove the company.")
        repo.remove_sponsor(conn, active["id"], user.id, db.utc_now(), reason)
        repo.set_payment_cash(conn, admission["id"], tenant)
        db.audit(conn, request, user, "STATUS_CHANGE", "ipd_admission_corporate",
                 str(active["id"]), {"status": "Removed", "reason": reason}, {"status": "Active"})
    return for_admission(request, user, admission["id"])


def receivables(request: Request, user: User, query: dict) -> dict:
    tenant = user.tenant_id
    with _engine(request).connect() as conn:
        branches = allowed_branch_ids(conn, user, db.active_branch(request),
                                      query.get("branchId"))
        if not branches:
            return {"rows": [], "totalDue": 0, "overdueDue": 0}
        company = query.get("corporateId")
        found = repo.receivable_bills(conn, tenant, branches, company)
        today = records.zoned_now(records.time_zone(conn, tenant))[0]
    mapped = [{
        "billId": str(r["id"]), "billNumber": r["billNumber"], "billType": r["billType"],
        "admissionId": str(r["admissionId"]), "admissionNumber": r["admissionNumber"],
        "patientName": "Patient" if r["patient"] is None else r["patient"],
        "corporateId": str(r["corporateId"]), "corporateName": r["billToName"],
        "employeeId": r["employeeId"], "authorisationRef": r["authorisationRef"],
        "issuedAt": local_iso(r["issuedAt"]), "dueDate": r["due_date"],
        "corporateShare": db.num(r["share"]), "paid": db.num(r["paid"]),
        "due": _round2(float(r["share"]) - float(r["paid"])),
        "daysOverdue": days_overdue(r["due_date"], today),
    } for r in found]
    return {"rows": mapped, "totalDue": _round2(sum(r["due"] for r in mapped)),
            "overdueDue": _round2(sum(r["due"] for r in mapped if r["daysOverdue"] > 0))}
