"""Advised plans: the estimate, its revisions, approval and conversion to an invoice."""

import calendar
import json
import re
from datetime import UTC, date, datetime, timedelta

from sqlalchemy.engine import Connection, Engine

from app.common.guards.auth import User
from app.common.filters.errors import bad_request, forbidden, not_found
from app.common.interceptors.response import iso_utc
from app.modules.patient_journey.repository import patient_journey_plans_repository as repo
from app.modules.patient_journey.service import patient_journey_money_service as money
from app.modules.patient_journey.entity.patient_journey_entity import DIRECTOR_ROLES, JSON_COLUMNS
from app.modules.patient_journey.service.patient_journey_common_service import (
    fixed,
    iso,
    num,
    profile_name,
    utc,
)
from app.modules.patient_journey.service.patient_journey_notify_service import notify_staff


def _today() -> str:
    return datetime.now(UTC).date().isoformat()


def _entity(row: dict) -> dict:
    result = {}
    for key, value in row.items():
        if key in ("createdAt", "updatedAt", "deletedAt"):
            value = iso(utc(value))
        elif isinstance(value, date):
            value = value.isoformat()
        elif key == "discountPercent" or hasattr(value, "hex"):
            value = str(value)
        result[key] = value
    return result


def _expired(plan: dict) -> dict:
    """A live plan past its date reads as expired; the status is derived, not swept."""
    if plan["status"] in ("ADVISED", "PROVISIONAL") and plan["validTill"].isoformat() < _today():
        plan["status"] = "EXPIRED"
    return plan


def list_plans(conn: Connection, patient_id: str, tenant_id: str) -> list[dict]:
    found = repo.list_plans(conn, patient_id, tenant_id)
    return [_entity(_expired(p)) for p in found if p["status"] != "SUPERSEDED"]


def _find(conn: Connection, plan_id: str, patient_id: str, tenant_id: str) -> dict:
    found = repo.find_locked(conn, plan_id, patient_id, tenant_id)
    if not found:
        raise not_found("Advised plan not found.")
    return found[0]


def _is_director(conn: Connection, user_id: str) -> bool:
    name = repo.role_name(conn, user_id)
    return (name or "").strip().lower() in DIRECTOR_ROLES


def _editable(conn: Connection, plan_id: str, patient_id: str, user: User) -> dict:
    plan = _find(conn, plan_id, patient_id, user.tenant_id)
    if plan["status"] == "CONVERTED":
        raise bad_request("This plan has been billed. Changes to it are billing adjustments,"
                          " not edits to the advice.")
    if plan["status"] in ("WITHDRAWN", "SUPERSEDED"):
        raise bad_request("This plan is no longer live.")
    if str(plan["advisedByUserId"]) != user.id and not _is_director(conn, user.id):
        raise forbidden("Only the advising physician or a Director may change this plan.")
    return plan


def _items(conn: Connection, tenant_id: str, items: list) -> list[dict]:
    """Snapshots the catalogue beside each line, so a later edit cannot rewrite a plan."""
    ids = list({i["procedureId"] for i in items if i.get("procedureId")})
    catalogue = {}
    if ids:
        catalogue = {str(r["id"]): r for r in repo.catalogue(conn, ids, tenant_id)}
    result = []
    for item in items:
        procedure = catalogue.get(item.get("procedureId") or "")
        if item.get("procedureId") and not procedure:
            raise bad_request("One or more selected procedures do not belong to this tenant.")
        days = money.interval_days(item)
        result.append({
            "procedureId": item.get("procedureId"), "name": item["name"].strip(),
            "sessions": num(item["sessions"]), "rate": num(item["rate"]),
            "catalogRate": num(procedure["baseCost"]) if procedure else None,
            "gstPercent": num(procedure["gstPercent"]) if procedure else 0,
            "taxTreatment": procedure["taxTreatment"] if procedure else "exempt",
            "area": (item.get("area") or "").strip() or None,
            "intervalWeeks": days // 7 if days and days % 7 == 0 else None,
            "intervalDays": days,
            "isInjectable": procedure["isInjectable"] if procedure else False})
    return result


def _gate(conn: Connection, items: list, dto: dict, user: User) -> dict | None:
    if not any(i["isInjectable"] for i in items):
        return None
    confirmed = [s.strip() for s in dto.get("injectablesAcknowledgements") or [] if s.strip()]
    if len(confirmed) < 4:
        raise bad_request("This plan includes an injectable. All injectables safety checks must be"
                          " confirmed before it can be saved.")
    return {"acknowledgements": confirmed, "acknowledgedByUserId": user.id,
            "acknowledgedByName": profile_name(conn, user.id),
            "acknowledgedAt": iso_utc(datetime.now(UTC))}


def _saved_package(conn: Connection, tenant_id: str, package_id: str) -> dict | None:
    found = repo.saved_package(conn, tenant_id, package_id)
    return found[0] if found else None


def _pricing(conn: Connection, tenant_id: str, dto: dict, current: dict | None) -> dict | None:
    """The package's price as saved, never a figure from the client."""
    given = "procedurePackageId" in dto
    if dto["planType"] != "PACKAGE" or (given and dto["procedurePackageId"] is None):
        return None
    if not given:
        return current
    saved = _saved_package(conn, tenant_id, dto["procedurePackageId"])
    if not saved:
        raise bad_request("The selected package does not belong to this clinic.")
    if not saved["isActive"]:
        raise bad_request(f"Package \"{saved['name']}\" is inactive and cannot be advised.")
    price = max(0.0, float(saved["packagePrice"] or 0))
    individual = money.round2(sum(
        float((line.get("baseCost") if line.get("totalCost") is None else line["totalCost"]) or 0)
        * max(1, int(float(line.get("count") or 0)))
        for line in saved["procedures"] or []))
    subtotal = money.round2(price)
    charged = money.gst(subtotal, saved["gstPercent"])
    return {
        "packageId": str(saved["id"]), "packageCode": saved["code"],
        "packageName": saved["name"], "packagePrice": num(price), "roomCharges": 0,
        "individualTotal": num(individual), "packageSubtotal": num(subtotal),
        "gstPercent": num(charged["rate"]), "gstAmount": num(charged["tax"]),
        "finalPrice": num(charged["total"]),
        "savings": num(money.round2(max(0.0, individual - charged["total"])))}


def _plan_tax(conn: Connection, tenant_id: str, pricing: dict | None, rate_id) -> dict | None:
    if not pricing or not rate_id:
        return pricing
    found = repo.tax_rate(conn, tenant_id, rate_id)
    if not found:
        raise not_found("Tax not found")
    rate = found[0]
    if not rate["isActive"]:
        raise bad_request("That tax is inactive. Choose another in GST & Taxes.")
    exempt = rate["isExempt"]
    charged = money.gst(pricing["packageSubtotal"], 0 if exempt else rate["ratePercent"],
                        "exempt" if exempt else "taxable")
    return {**pricing, "taxRateId": str(rate["id"]), "gstPercent": num(charged["rate"]),
            "gstAmount": num(charged["tax"]), "finalPrice": num(charged["total"]),
            "savings": num(money.round2(max(0.0, pricing["individualTotal"] - charged["total"])))}


def _approval(conn: Connection, tenant_id: str, items: list, discount: float,
              pricing: dict | None, payment_plan: str | None) -> tuple[str, str | None]:
    """Whether the plan stands on its own or waits for a Director."""
    if discount > money.discount_cap(payment_plan):
        return "PROVISIONAL", f"Discount {num(discount)}% — pending Director approval"
    if pricing:
        saved = _saved_package(conn, tenant_id, pricing["packageId"])
        covered: dict = {}
        for line in (saved["procedures"] if saved else None) or []:
            count = max(1, float(line.get("count") or 1))
            covered[line.get("procedureId")] = covered.get(line.get("procedureId"), 0) + count
        wanted: dict = {}
        for item in items:
            if item["procedureId"]:
                wanted[item["procedureId"]] = (
                    wanted.get(item["procedureId"], 0) + item["sessions"])
        for item in items:
            key = item["procedureId"]
            if not key or wanted.get(key, 0) > covered.get(key, 0):
                return ("PROVISIONAL", f'"{item["name"]}" is beyond what the package includes'
                        " — pending Director approval")
        return "ADVISED", None
    for item in items:
        catalogue = item["catalogRate"]
        if catalogue is not None and catalogue > 0 and item["rate"] < catalogue * (1 - 10 / 100):
            return ("PROVISIONAL",
                    f'Rate override on "{item["name"]}" — pending Director approval')
    return "ADVISED", None


def _values(conn: Connection, user: User, dto: dict, current: dict | None) -> dict:
    """What a new plan and a revision of one share, checked in NestJS's order."""
    tenant = user.tenant_id
    items = _items(conn, tenant, dto["items"])
    discount = float(dto.get("discountPercent") or 0)
    payment_plan = ((dto.get("paymentPlan") or "").strip()
                    or (current["paymentPlan"] if current else None) or None)
    cap = money.discount_cap(payment_plan)
    reason = (dto.get("discountReason") or "").strip()
    if discount > cap and reason != money.DIRECTOR_SPECIAL:
        named = f' for "{payment_plan}"' if payment_plan else ""
        raise bad_request(f"Up to {cap}%{named}. For more, choose \"{money.DIRECTOR_SPECIAL}\".")
    kept = current["packagePricing"] if current else None
    pricing = _pricing(conn, tenant, dto, kept)
    rate_id = dto.get("taxRateId")
    if current and "taxRateId" not in dto:
        rate_id = (kept or {}).get("taxRateId")
    pricing = _plan_tax(conn, tenant, pricing, rate_id)
    validity = dto.get("packageValidity")
    valid_till = dto.get("validTill")
    if valid_till is None:
        valid_till = (datetime.now(UTC) + timedelta(days=30)).date().isoformat()
    values = {
        "tenantId": tenant, "name": dto["name"].strip(), "planType": dto["planType"],
        "items": items, "packagePricing": pricing,
        "packageValidity": validity.strip()
        if dto["planType"] == "PACKAGE" and validity is not None else None,
        "discountPercent": fixed(discount), "validTill": valid_till,
        "discountReason": reason or None, "paymentPlan": payment_plan,
        "injectablesGate": _gate(conn, items, dto, user),
    }
    values["status"], values["note"] = _approval(
        conn, tenant, items, discount, pricing, payment_plan)
    return values


def _insert(conn: Connection, values: dict) -> dict:
    stored = {k: json.dumps(v) if k in JSON_COLUMNS and v is not None else v
              for k, v in values.items()}
    return repo.insert_plan(conn, stored)


def _estimate_number(conn: Connection, tenant_id: str) -> str:
    prefix = f"EST/{_today()[:4]}/"
    last = repo.last_estimate_no(conn, tenant_id, prefix)
    digits = (last or "0").split("/")[-1]
    return f"{prefix}{(int(digits) if digits.isdigit() else 0) + 1:04d}"


def _describe(engine: Engine, plan: dict) -> str:
    with engine.connect() as conn:
        name = repo.patient_name(conn, plan["patientId"])
    total = money.totals(plan["items"], plan["packagePricing"], plan["discountPercent"])
    return (f'"{plan["name"]}" ({plan["estimateNo"]} v{plan["version"]}) for'
            f' {(name or "").strip() or "a patient"}, {money.rupees(total["payable"])}')


def _notify(engine: Engine, user: User, plan: dict, event: str, title: str, message: str,
            kind: str, *, label: str = "Open patient", **recipients) -> None:
    notify_staff(
        engine, user.tenant_id, user.id, event, title=title, message=message, kind=kind,
        entity_type="patient_advised_plan", entity_id=str(plan["id"]), label=label,
        url=f"/patients/all-patients/{plan['patientId']}", **recipients)


def _tell_directors(engine: Engine, user: User, plan: dict, title: str, lead: str) -> None:
    pending = plan["status"] == "PROVISIONAL"
    note = f" {plan['note']}." if pending and plan["note"] else ""
    _notify(engine, user, plan, "staff_plan_approval", title,
            f"{lead} {_describe(engine, plan)}.{note}", "warning" if pending else "info",
            label="Review plan" if pending else "Open patient", directors=True)


def _actor(engine: Engine, user: User) -> str | None:
    with engine.connect() as conn:
        return profile_name(conn, user.id)


def create(engine: Engine, patient_id: str, user: User, dto: dict) -> dict:
    with engine.begin() as conn:
        values = _values(conn, user, dto, None)
        values.update(
            patientId=patient_id, estimateNo=_estimate_number(conn, user.tenant_id), version=1,
            advisedByUserId=user.id, advisedByName=profile_name(conn, user.id),
            advisedOn=_today(), screeningCautions=dto.get("screeningCautions") or [])
        plan = _insert(conn, values)
    if plan["status"] == "PROVISIONAL":
        _tell_directors(engine, user, plan, "Advised plan needs your approval",
                        f"{plan['advisedByName'] or 'A doctor'} advised")
    return _entity(plan)


def revise(engine: Engine, patient_id: str, plan_id: str, user: User, dto: dict) -> dict:
    with engine.begin() as conn:
        current = _editable(conn, plan_id, patient_id, user)
        was_pending = current["status"] == "PROVISIONAL"
        values = _values(conn, user, dto, current)
        cautions = dto.get("screeningCautions")
        values.update(
            patientId=patient_id, estimateNo=current["estimateNo"],
            version=current["version"] + 1, advisedByUserId=current["advisedByUserId"],
            advisedByName=current["advisedByName"], advisedOn=current["advisedOn"],
            screeningCautions=current["screeningCautions"] if cautions is None else cautions,
            changeReason=dto["changeReason"].strip())
        repo.supersede(conn, current["id"])
        plan = _insert(conn, values)
    if was_pending or plan["status"] == "PROVISIONAL":
        _tell_directors(
            engine, user, plan,
            "Revised plan needs your approval" if plan["status"] == "PROVISIONAL"
            else "Plan revised - approval no longer needed",
            f"{_actor(engine, user) or 'A doctor'} revised (v{plan['version']}:"
            f" {plan['changeReason']})")
    return _entity(plan)


def _change(conn: Connection, plan_id, values: dict) -> dict:
    return repo.change(conn, plan_id, values)


def withdraw(engine: Engine, patient_id: str, plan_id: str, user: User, reason: str) -> dict:
    with engine.begin() as conn:
        current = _editable(conn, plan_id, patient_id, user)
        plan = _change(conn, current["id"],
                       {"status": "WITHDRAWN", "changeReason": reason.strip()})
    if current["status"] == "PROVISIONAL":
        _tell_directors(
            engine, user, plan, "Plan withdrawn - approval no longer needed",
            f"{_actor(engine, user) or 'A doctor'} withdrew ({plan['changeReason']})")
    return _entity(plan)


def approve(engine: Engine, patient_id: str, plan_id: str, user: User) -> dict:
    with engine.begin() as conn:
        current = _expired(_find(conn, plan_id, patient_id, user.tenant_id))
        if current["status"] != "PROVISIONAL":
            raise bad_request(
                "This estimate has expired. Revise it with a new validity date first."
                if current["status"] == "EXPIRED"
                else "Only a plan awaiting Director approval can be approved.")
        if not _is_director(conn, user.id):
            raise forbidden("Only a Director may approve this plan.")
        approver = profile_name(conn, user.id) or "a Director"
        reason = re.sub(r"(?i)\s*[—-]\s*pending Director approval\s*$", "",
                        current["note"] or "").strip()
        note = f"Approved by {approver} on {_today()}{f' — {reason}' if reason else ''}"
        plan = _change(conn, current["id"], {"status": "ADVISED", "note": note})
    because = f" ({reason})" if reason else ""
    _notify(engine, user, plan, "staff_plan_decision", "Advised plan approved",
            f"{approver} approved {_describe(engine, plan)}{because}. It can now be billed and"
            " its sittings booked.", "success", users=(plan["advisedByUserId"],),
            slugs=("tenant:patient.advised-plan:convert",))
    return _entity(plan)


def _branch(conn: Connection, tenant_id: str, patient_id: str, preferred: str | None) -> str | None:
    """resolveBillingBranchId: without a branch the bill drops out of the branch's lists."""
    preferred = (preferred or "").strip()
    if preferred:
        found = repo.branch_by_id(conn, preferred, tenant_id)
        if found:
            return str(found)
    visit = repo.latest_visit_branch(conn, tenant_id, patient_id)
    if visit:
        return str(visit)
    only = repo.tenant_branches(conn, tenant_id)
    return str(only[0]) if len(only) == 1 else None


def _write_invoice(conn: Connection, plan: dict, sums: dict, dto: dict, user: User,
                   preferred_branch: str | None) -> dict:
    paid = money.round2(dto["amountNow"])
    pricing = plan["packagePricing"]
    if pricing:
        # A package bills as one line; its procedures say what it includes.
        rate = float(pricing.get("gstPercent") or 0)
        lines = [{
            "description": f"{pricing.get('packageName') or plan['name']} (package)", "qty": 1,
            "rate": fixed(sums["subtotal"]), "amount": fixed(sums["subtotal"]), "sortOrder": 0,
            "taxRateId": pricing.get("taxRateId"), "gstPercent": fixed(rate),
            "taxTreatment": "taxable" if rate > 0 else "exempt"}]
    else:
        lines = [{
            "description": f"{i['name']} × {i['sessions']}" if i["sessions"] > 1 else i["name"],
            "qty": i["sessions"], "rate": fixed(money.round2(i["rate"])),
            "amount": fixed(money.round2(i["sessions"] * i["rate"])), "sortOrder": index,
            "gstPercent": fixed(i.get("gstPercent")),
            "taxTreatment": "taxable" if i.get("taxTreatment") == "taxable" else "exempt"}
            for index, i in enumerate(plan["items"])]
    billed = money.tax_invoice(lines, sums["discountAmount"])
    total = billed.pop("total")
    now = datetime.now(UTC)
    last = repo.last_invoice_number(conn, f"INV-{now:%Y%m%d}%")
    digits = (last or "0").split("-")[-1].strip()
    number = f"INV-{now:%Y%m%d}-{(int(digits) if digits.isdigit() else 0) + 1:04d}"
    notes = [f"Converted from advised plan {plan['estimateNo']} v{plan['version']}",
             (dto.get("paymentPlan") or "").strip()]
    invoice = repo.insert_invoice(conn, {
        "tenantId": user.tenant_id, "patientId": plan["patientId"],
        "branchId": _branch(conn, user.tenant_id, str(plan["patientId"]), preferred_branch),
        "invoiceNumber": number, "invoiceDate": f"{_today()}T00:00:00Z", "dueDate": _today(),
        "currency": "INR",
        "status": "paid" if paid >= total else "partial" if paid > 0 else "pending",
        **billed, "total": fixed(total), "legacyTax": "0.00", "amountPaid": fixed(paid),
        "amountDue": fixed(max(0.0, money.round2(total - paid))),
        "paymentMethod": dto["paymentMode"] if paid > 0 else None,
        "paidAt": now if paid >= total else None, "refundStatus": "none", "waived": False,
        "notes": " · ".join(n for n in notes if n), "createdByUserId": user.id,
        "updatedByUserId": user.id})
    for line in lines:
        repo.insert_invoice_item(conn, {
            "tenantId": user.tenant_id, "invoiceId": invoice["id"], "serviceType": "other", **line})
    if paid > 0:
        repo.insert_payment(conn, {
            "tenantId": user.tenant_id, "invoiceId": invoice["id"], "amount": fixed(paid),
            "method": dto["paymentMode"], "source": "manual", "status": "success",
            "notes": f"Collected at conversion of {plan['estimateNo']} v{plan['version']}",
            "paidAt": now, "recordedByUserId": user.id})
    return invoice


def _add_months(start: date, months: int) -> date:
    """Date.setUTCMonth: a day past the month's end rolls into the next one."""
    year, month = divmod(start.month - 1 + months, 12)
    year, month = start.year + year, month + 1
    last = calendar.monthrange(year, month)[1]
    if start.day <= last:
        return date(year, month, start.day)
    return date(year, month, last) + timedelta(days=start.day - last)


def convert(engine: Engine, patient_id: str, plan_id: str, user: User, dto: dict,
            preferred_branch: str | None) -> dict:
    with engine.begin() as conn:
        plan = _find(conn, plan_id, patient_id, user.tenant_id)
        if plan["status"] == "CONVERTED":
            raise bad_request("This plan has already been converted to billing.")
        if plan["status"] == "PROVISIONAL":
            raise bad_request("This plan is awaiting Director approval and cannot be billed yet.")
        if plan["status"] != "ADVISED":
            raise bad_request("Only a live advised plan can be converted to billing.")
        if any(i.get("isInjectable") for i in plan["items"]) and not plan["injectablesGate"]:
            raise bad_request("This plan includes an injectable. The injectables safety gate must"
                              " be completed before it can be billed.")
        sums = money.totals(plan["items"], plan["packagePricing"], plan["discountPercent"])
        if dto["amountNow"] > sums["payable"]:
            raise bad_request("Amount collected cannot be more than the payable total.")
        invoice = _write_invoice(conn, plan, sums, dto, user, preferred_branch)
        gaps = [d for d in map(money.interval_days, plan["items"]) if d is not None]
        bought = datetime.now(UTC).date()
        package = repo.insert_package(conn, {
            "tenantId": plan["tenantId"], "patientId": plan["patientId"],
            "packageName": plan["name"][:160], "packageCode": plan["estimateNo"],
            "sittingsPurchased": sum(i["sessions"] for i in plan["items"]),
            "sittingsCompleted": 0, "gapDays": min(gaps, default=0),
            "assignedDoctorId": plan["advisedByUserId"],
            "assignedDoctorName": plan["advisedByName"], "price": fixed(sums["payable"]),
            "purchaseDate": bought, "status": "active",
            "expiryDate": _add_months(bought, money.validity_months(plan["packageValidity"]))})
        plan = _change(conn, plan["id"], {
            "invoiceId": invoice["id"], "invoiceNumber": invoice["invoiceNumber"],
            "status": "CONVERTED", "patientPackageId": package["id"]})
    collected = (f" with {money.rupees(dto['amountNow'])} collected now"
                 if dto["amountNow"] > 0 else "")
    _notify(engine, user, plan, "staff_plan_decision", "Your advised plan was sold",
            f"{_describe(engine, plan)} was billed on invoice {plan['invoiceNumber']}{collected}."
            " Its sittings are ready to book, assigned to you.", "success",
            users=(plan["advisedByUserId"],))
    return _entity(plan)
