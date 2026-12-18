"""ipd-packages.service.ts: the package master and the package on a stay.

The arithmetic and the posting of charges belong to ipd_billing, which is imported inside the
functions that use it so that this package still loads on its own.
"""

from fastapi import Request
from sqlalchemy.exc import IntegrityError

from app.common.filters.errors import ApiError, not_found
from app.common.guards.auth import User
from app.modules.ipd_beds.service import ipd_beds_common_service as common
from app.modules.ipd_packages.repository import ipd_packages_repository as repo
from app.modules.ipd_packages.entity.ipd_packages_entity import CODE as _CODE
from app.modules.ipd_packages.entity.ipd_packages_entity import MAX_DAYS  # noqa: F401
from app.modules.ipd_packages.entity.ipd_packages_entity import PACKAGE_SOURCE as _PACKAGE_SOURCE


def _terms_problem(dto: dict) -> str | None:
    """The faults of packageTermsProblem that the DTO does not already rule out."""
    if not _CODE.fullmatch(dto["code"].strip()):
        return "The code is 2 to 30 letters, numbers, dashes or underscores"
    if len(dto["name"].strip()) < 3:
        return "Give the package a name"
    kinds = dto["includedChargeTypes"]
    if len(set(kinds)) != len(kinds):
        return "A kind of charge is listed twice"
    return None


def _package_dtos(conn, tenant: str, rows: list[dict]) -> list[dict]:
    if not rows:
        return []
    from app.modules.ipd_billing.service import ipd_billing_money_service as money

    branches = {r["id"]: r["name"] for r in repo.branch_names(conn, tenant)}
    used = {r["packageId"]: r["n"]
            for r in repo.usage_counts(conn, tenant, [r["id"] for r in rows])}
    number = common.plain_number
    return [{
        "id": r["id"], "code": r["code"], "name": r["name"], "description": r["description"],
        "price": number(r["price"]), "gstPercent": number(r["gstPercent"]),
        "total": number(money.line_amounts(1, float(r["price"]), float(r["gstPercent"]))[2]),
        "includedDays": r["includedDays"], "includedChargeTypes": r["includedChargeTypes"],
        "branchId": r["branchId"], "branchName": branches.get(r["branchId"]),
        "isActive": r["isActive"], "timesUsed": used.get(r["id"], 0),
    } for r in rows]


def list_packages(request: Request, user: User, include_retired: bool) -> list[dict]:
    with request.app.state.engine.connect() as conn:
        rows = repo.list_packages(conn, user.tenant_id, include_retired)
        return _package_dtos(conn, user.tenant_id, rows)


def _find_package(conn, tenant: str, package_id: str) -> dict:
    row = repo.find_package(conn, tenant, package_id)
    if not row:
        raise not_found("Package not found")
    return row


def upsert(request: Request, user: User, dto: dict) -> dict:
    problem = _terms_problem(dto)
    if problem:
        raise ApiError(422, problem)
    engine, tenant = request.app.state.engine, user.tenant_id
    try:
        with engine.begin() as conn:
            branch = dto.get("branchId")
            if branch:
                if not repo.branch_exists(conn, tenant, branch):
                    raise not_found("Branch not found")
                common.check_branch(conn, user, branch)
            row = _find_package(conn, tenant, dto["id"]) if dto.get("id") else None
            price, gst = dto["price"], dto.get("gstPercent")
            values = {
                "code": dto["code"].strip().upper(), "name": dto["name"].strip(),
                "description": common.trimmed(dto.get("description")), "price": price,
                "gstPercent": 0 if gst is None else gst,
                "includedDays": None if dto.get("includedDays") is None
                else int(dto["includedDays"]),
                "includedChargeTypes": tuple(dto["includedChargeTypes"]), "branchId": branch,
                "updatedByUserId": user.id,
            }
            if "isActive" in dto:
                values["isActive"] = dto["isActive"]
            if row:
                saved = repo.update_package(conn, row, values)
            else:
                saved = repo.insert_package(conn, {
                    "tenantId": tenant, "createdByUserId": user.id, "isActive": True, **values})
            common.audit(conn, request, user, "UPDATE" if dto.get("id") else "CREATE",
                         "ipd_package", saved["id"],
                         new={"code": saved["code"], "price": common.plain_number(price),
                              "isActive": saved["isActive"]})
    except IntegrityError as error:
        if getattr(error.orig, "pgcode", None) != "23505":
            raise
        raise common.conflict("Another package already uses this code") from error
    with engine.connect() as conn:
        return _package_dtos(conn, tenant, [_find_package(conn, tenant, saved["id"])])[0]


def retire(request: Request, user: User, package_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        row = _find_package(conn, user.tenant_id, package_id)
        saved = repo.update_package(conn, row,
                                    {"isActive": False, "updatedByUserId": user.id})
        common.audit(conn, request, user, "UPDATE", "ipd_package", saved["id"],
                     new={"isActive": False})
        return _package_dtos(conn, user.tenant_id, [saved])[0]


def _admission(conn, user: User, admission_id: str) -> dict:
    """findOne then assertBranchAllowed: another branch is a 403, not a 404."""
    row = repo.find_admission(conn, user.tenant_id, admission_id)
    if not row:
        raise not_found("Admission not found")
    common.check_branch(conn, user, row["branchId"])
    return row


def _applied_dto(row: dict, first_day: str, names: dict) -> dict:
    from app.modules.ipd_billing.service import ipd_billing_money_service as money

    number = common.plain_number
    return {
        "id": row["id"], "packageId": row["packageId"], "code": row["code"], "name": row["name"],
        "price": number(row["price"]), "gstPercent": number(row["gstPercent"]),
        "includedDays": row["includedDays"], "includedChargeTypes": row["includedChargeTypes"],
        "firstDay": first_day,
        "lastDay": money.package_last_day(first_day, row["includedDays"]),
        "status": row["status"],
        "appliedByName": names.get(row["appliedByUserId"], "Staff"),
        "appliedAt": common.iso(row["appliedAt"]),
        "removedByName": names.get(row["removedByUserId"], "Staff")
        if row["removedByUserId"] else None,
        "removedAt": common.iso(row["removedAt"]) if row["removedAt"] else None,
        "removeReason": row["removeReason"],
    }


def _final_bill(conn, admission_id: str) -> dict | None:
    return repo.final_bill(conn, admission_id)


def for_admission(request: Request, user: User, admission_id: str) -> dict:
    from app.modules.appointments.repository import appointments_repository as records
    from app.modules.ipd_billing.service import ipd_billing_ledger_service as ledger
    from app.modules.ipd_billing.service import ipd_billing_money_service as money

    tenant = user.tenant_id
    with request.app.state.engine.connect() as conn:
        admission = _admission(conn, user, admission_id)
        applied = repo.applied_for_admission(conn, tenant, admission_id)
        charges = repo.charges_for_admission(conn, tenant, admission_id)
        final = _final_bill(conn, admission_id)
        first_day = ledger.admission_day(admission, records.time_zone(conn, tenant))
        ids = [u for a in applied for u in (a["appliedByUserId"], a["removedByUserId"]) if u]
        names = {p["userId"]: f"{p['firstName'] or ''} {p['lastName'] or ''}".strip() or "Staff"
                 for p in repo.profile_names(conn, ids)}
    active = next((a for a in applied if a["status"] == "Active"), None)
    deviation, warnings = None, []
    if active:
        deviation = money.package_deviation(
            charges, active["includedChargeTypes"],
            money.package_last_day(first_day, active["includedDays"]),
            float(active["price"]), float(active["gstPercent"]))
        warnings = money.deviation_warnings(active["name"], deviation, active["includedDays"])
    billed = any(c["sourceType"] == _PACKAGE_SOURCE and c["status"] == "Billed" for c in charges)
    locked = None
    if final:
        locked = (f"The final bill {final['billNumber']} has been issued."
                  " Cancel it to change the package.")
    elif active and billed:
        locked = "The package is already on an issued bill. Cancel that bill to change the package."
    return {
        "active": _applied_dto(active, first_day, names) if active else None,
        "deviation": deviation, "warnings": warnings, "canChange": locked is None,
        "lockedReason": locked,
        "history": [_applied_dto(a, first_day, names) for a in applied if a["status"] != "Active"],
    }


def _lock(conn, admission_id: str) -> None:
    repo.lock_admission(conn, admission_id)


def apply(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    from app.modules.appointments.repository import appointments_repository as records
    from app.modules.ipd_billing.service import ipd_billing_ledger_service as ledger
    from app.modules.ipd_billing.service import ipd_billing_money_service as money

    engine, tenant = request.app.state.engine, user.tenant_id
    with engine.connect() as conn:
        admission = _admission(conn, user, admission_id)
        zone = records.time_zone(conn, tenant)
    try:
        with engine.begin() as conn:
            _lock(conn, admission_id)
            final = _final_bill(conn, admission_id)
            if final:
                raise common.conflict(f"The final bill {final['billNumber']} has been issued."
                                      " Cancel it to apply a package.")
            current = repo.current_package(conn, tenant, admission_id)
            if current:
                raise common.conflict(f'This stay is already on "{current["name"]}".'
                                      " Remove it first to change the package.")
            package = _find_package(conn, tenant, dto["packageId"])
            if not package["isActive"]:
                raise common.conflict("This package has been retired")
            if package["branchId"] and package["branchId"] != admission["branchId"]:
                raise common.conflict(
                    "This package is not offered in the branch the patient is admitted to")
            # Money already billed cannot be taken back through a later bill.
            last = money.package_last_day(ledger.admission_day(admission, zone),
                                          package["includedDays"])
            billed = [c for c in repo.billed_charges(conn, admission_id)
                      if money.is_covered(c, package["includedChargeTypes"], last)]
            if billed:
                numbers = repo.bill_numbers(conn, list({c["billId"] for c in billed}))
                raise common.conflict(
                    "Some of what this package covers is already on bill "
                    f"{', '.join(b['billNumber'] for b in numbers)}."
                    " Cancel that bill before applying the package.")
            saved = repo.insert_applied(conn, {
                "tenantId": tenant, "branchId": admission["branchId"],
                "admissionId": admission_id, "patientId": admission["patientId"],
                "packageId": package["id"], "code": package["code"], "name": package["name"],
                "price": package["price"], "gstPercent": package["gstPercent"],
                "includedDays": package["includedDays"],
                "includedChargeTypes": tuple(package["includedChargeTypes"]), "status": "Active",
                "appliedByUserId": user.id, "appliedAt": common.now()})
            common.audit(conn, request, user, "CREATE", "ipd_admission_package", saved["id"],
                         new={"admissionId": admission_id, "packageId": package["id"],
                              "price": common.plain_number(package["price"])})
    except IntegrityError as error:
        if getattr(error.orig, "pgcode", None) != "23505":
            raise
        raise common.conflict("This stay is already on a package") from error
    ledger.sync_admission(engine, admission_id, tenant)
    return for_admission(request, user, admission_id)


def remove(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    from app.modules.ipd_billing.service import ipd_billing_ledger_service as ledger

    engine, tenant = request.app.state.engine, user.tenant_id
    with engine.connect() as conn:
        _admission(conn, user, admission_id)
    reason = dto["reason"].strip()
    if len(reason) < 5:
        raise ApiError(422, "Say why the package is being removed")
    with engine.begin() as conn:
        _lock(conn, admission_id)
        active = repo.active_applied(conn, tenant, admission_id)
        if not active:
            raise not_found("This stay is not on a package")
        final = _final_bill(conn, admission_id)
        if final:
            raise common.conflict(f"The final bill {final['billNumber']} has been issued."
                                  " Cancel it to remove the package.")
        if repo.package_charge_billed(conn, admission_id, _PACKAGE_SOURCE):
            raise common.conflict("The package is already on an issued bill."
                                  " Cancel that bill before removing the package.")
        repo.update_applied(conn, active, {
            "status": "Removed", "removedAt": common.now(), "removedByUserId": user.id,
            "removeReason": reason})
        common.audit(conn, request, user, "UPDATE", "ipd_admission_package", active["id"],
                     old={"status": "Active"}, new={"status": "Removed", "reason": reason})
    ledger.sync_admission(engine, admission_id, tenant)
    return for_admission(request, user, admission_id)
