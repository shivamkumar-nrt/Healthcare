"""ipd-orders.service.ts and ipd-lab-orders.service.ts."""

import json
import logging
import re
from datetime import UTC, datetime, timedelta

from fastapi import Request

from app.common.guards.auth import User
from app.common.filters.errors import ApiError, not_found
from app.core.iso_dates import parse
from app.modules.ipd_beds.service import ipd_beds_common_service as common
from app.modules.ipd_clinical.service.ipd_clinical_chart_service import clinic_zone
from app.modules.ipd_clinical.service.ipd_clinical_drafts_service import claim_ai_draft
from app.modules.ipd_orders.repository import ipd_orders_repository as repo
from app.modules.ipd_orders.service import ipd_orders_rules_service as rules
from app.modules.ipd_orders.entity.ipd_orders_entity import CLOSED, DRAFT_USES
from app.modules.lab.service import lab_orders_service as lab_orders

logger = logging.getLogger("klinivate")


def _engine(request: Request):
    return request.app.state.engine


def _aware(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC)


def _number(value):
    return common.plain_number(value)


def _admission(conn, request: Request, user: User, admission_id: str, active: bool) -> dict:
    where = ["id = :id", '"tenantId" = :tenant', '"deletedAt" IS NULL']
    params = {"id": admission_id, "tenant": user.tenant_id}
    common.branch_condition(conn, request, user, '"branchId"', where, params)
    row = repo.find_admission(conn, where, params)
    if not row:
        raise not_found("Admission not found")
    if active and row["status"] != "Active":
        raise common.conflict(CLOSED)
    return row


def _like(term: str) -> str:
    return "%" + re.sub(r"[\\%_]", lambda m: "\\" + m[0], term) + "%"


# -- search and safety --

def search_medicines(request: Request, user: User, query: str) -> list[dict]:
    term = query.strip()
    if len(term) < 2:
        return []
    with _engine(request).connect() as conn:
        found = repo.search_medicines(conn, user.tenant_id, _like(term))
    return [{
        "id": m["id"], "name": m["name"], "genericName": m["genericName"],
        "strength": m["strength"] if m["strength"] is not None else "",
        "dosageForm": m["dosageForm"], "isHighAlert": rules.is_high_alert(m),
    } for m in found]


def search_tests(request: Request, user: User, query: str) -> list[dict]:
    term = query.strip()
    if len(term) < 2:
        return []
    with _engine(request).connect() as conn:
        found = repo.search_tests(conn, user.tenant_id, _like(term))
    return [{
        "id": r["id"], "name": r["name"], "shortName": r["shortName"],
        "category": r["category"], "sampleType": r["sampleType"], "price": _number(r["price"]),
        "fastingRequired": bool(r["fastingRequired"]),
    } for r in found]


def _medicine(conn, tenant: str, medicine_id: str) -> dict:
    row = repo.find_medicine(conn, tenant, medicine_id)
    if not row:
        raise not_found("Medicine not found")
    return row


def _evaluate(conn, tenant: str, admission: dict, medicine: dict) -> tuple[dict, list]:
    patient = repo.patient_allergies(conn, admission["patientId"])
    allergies = [a for a in ((patient and patient["allergies"]) or []) if a]
    active = repo.running_medications(conn, tenant, admission["id"])
    interaction_rules = repo.interaction_rules(conn, tenant)
    return rules.evaluate(medicine, allergies, active, interaction_rules), allergies


def check_safety(request: Request, user: User, admission_id: str, medicine_id: str) -> dict:
    with _engine(request).connect() as conn:
        admission = _admission(conn, request, user, admission_id, False)
        medicine = _medicine(conn, user.tenant_id, medicine_id)
        safety, allergies = _evaluate(conn, user.tenant_id, admission, medicine)
    return {
        "patientAllergies": allergies, "allergies": safety["allergies"],
        "interactions": [{"severity": f["severity"], "effect": f["effect"],
                          "advice": f["advice"], "withMedicine": f["first"]["name"]}
                         for f in safety["interactions"]],
        "duplicates": safety["duplicates"], "isHighAlert": safety["isHighAlert"],
        "requiresOverride": safety["requiresOverride"],
    }


# -- reading --

def _lab_info(conn, tenant: str, order_ids: list[str]) -> dict:
    if not order_ids:
        return {}
    info = {}
    for link in repo.investigation_links(conn, tenant, order_ids):
        lab = repo.lab_order_status(conn, tenant, link["labOrderId"])
        if not lab:
            logger.warning("Could not read lab order %s: not found", link["labOrderId"])
            continue
        tests, flags = [], []
        for item in repo.lab_order_items(conn, link["labOrderId"]):
            results = repo.lab_item_results(conn, item["id"])
            flags += [r["flag"] for r in results]
            tests.append({"name": item["testName"], "status": item["status"],
                          "results": results})
        info[link["orderId"]] = {
            "labOrderId": link["labOrderId"], "status": lab["status"], "tests": tests,
            "hasCritical": "Critical" in flags,
            "hasAbnormal": any(f != "Normal" for f in flags),
            "clinicalInfo": link["clinicalInfo"],
        }
    return info


def _dtos(conn, tenant: str, orders: list[dict]) -> list[dict]:
    if not orders:
        return []
    ids = [o["id"] for o in orders]
    medicines = {m["orderId"]: m for m in repo.order_medications(conn, tenant, ids)}
    counts: dict[str, dict] = {}
    for row in repo.dose_counts(conn, tenant, ids):
        counts.setdefault(row["orderId"], {})[row["status"]] = row
    labs = _lab_info(conn, tenant, [o["id"] for o in orders if o["orderType"] == "Lab"])
    users = {o["orderedByUserId"] for o in orders}
    users |= {h["byUserId"] for o in orders for h in o["statusHistory"]}
    names = {"system": "System"}
    names.update({
        p["userId"]: f"{p['firstName'] or ''} {p['lastName'] or ''}".strip() or "Staff"
        for p in repo.staff_profiles(conn, [u for u in users if u != "system"])})

    result = []
    for order in orders:
        med = medicines.get(order["id"])
        own = counts.get(order["id"], {})

        def total(*statuses, own=own):
            return sum(own[s]["n"] for s in statuses if s in own)

        next_due = own.get("Pending", {}).get("next")
        result.append({
            "id": order["id"], "admissionId": order["admissionId"],
            "orderType": order["orderType"], "status": order["status"],
            "priority": order["priority"],
            "orderedByName": names.get(order["orderedByUserId"], "Staff"),
            "orderedAt": common.iso(order["orderedAt"]), "startAt": common.iso(order["startAt"]),
            "stopAt": common.iso(order["stopAt"]) if order["stopAt"] else None,
            "instruction": order["instruction"],
            "medication": {
                "medicineId": med["medicineId"], "medicineName": med["medicineName"],
                "genericName": med["genericName"], "doseAmount": _number(med["doseAmount"]),
                "doseUnit": med["doseUnit"], "route": med["route"],
                "frequency": med["frequency"],
                "frequencyLabel": rules.FREQUENCY_LABELS.get(med["frequency"], med["frequency"]),
                "durationDays": med["durationDays"], "isPrn": med["isPrn"],
                "prnIndication": med["prnIndication"], "indication": med["indication"],
                "instructions": med["instructions"], "isHighAlert": med["isHighAlert"],
                "overrideReason": med["overrideReason"],
            } if med else None,
            "doses": {
                "pending": total("Pending"), "given": total("Administered"),
                "notGiven": total("Held", "Refused", "Omitted", "Missed"),
                "nextDueAt": common.iso(next_due) if next_due else None,
            } if med else None,
            "lab": labs.get(order["id"]),
            "statusHistory": [
                {"status": h["status"], "at": h["at"],
                 "byName": names.get(h["byUserId"], "Staff"), "reason": h["reason"]}
                for h in order["statusHistory"]],
        })
    return result


def _find_order(conn, tenant: str, order_id: str, lock: bool = False) -> dict | None:
    return repo.find_order(conn, tenant, order_id, lock)


def _order_dto(request: Request, user: User, order_id: str) -> dict:
    with _engine(request).connect() as conn:
        order = _find_order(conn, user.tenant_id, order_id)
        if not order:
            raise not_found("Order not found")
        return _dtos(conn, user.tenant_id, [order])[0]


def list_orders(request: Request, user: User, admission_id: str) -> list[dict]:
    with _engine(request).connect() as conn:
        _admission(conn, request, user, admission_id, False)
        orders = repo.admission_orders(conn, user.tenant_id, admission_id)
        return _dtos(conn, user.tenant_id, orders)


# -- placing --

def _history(status: str, user_id: str, at: datetime, reason: str | None) -> dict:
    return {"status": status, "at": common.iso(at), "byUserId": user_id, "reason": reason}


def _new_order(conn, user: User, admission: dict, now: datetime, draft, values: dict) -> dict:
    return repo.insert_order(conn, {
        "tenantId": user.tenant_id, "branchId": admission["branchId"],
        "admissionId": admission["id"], "patientId": admission["patientId"], "status": "Active",
        "orderedByUserId": user.id, "orderedAt": now, "stopAt": None,
        "entryMode": "ai" if draft else "manual", "aiDraftId": draft, "createdAt": now,
        "statusHistory": [_history("Active", user.id, now, None)], **values})


def _generate(conn, order_id: str, frequency: str, start: datetime, since: datetime,
              until: datetime, zone) -> int:
    """Writes the dose chart rows; instants are aware UTC."""
    times = rules.dose_times(frequency, start, since, until, zone)
    if not times:
        return 0
    return repo.generate_doses(conn, order_id, [common.naive_utc(t) for t in times])


def place_medication(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    engine, tenant = _engine(request), user.tenant_id
    with engine.connect() as conn:
        admission = _admission(conn, request, user, admission_id, True)
    now = common.now()
    now = now.replace(microsecond=now.microsecond // 1000 * 1000)
    try:
        start = common.naive_utc(parse(dto["startAt"])) if dto.get("startAt") else now
    except ValueError as error:
        raise ApiError(500, "Internal server error") from error  # NestJS saves Invalid Date
    if start < now - timedelta(hours=2) or start > now + timedelta(days=7):
        raise ApiError(422, "The start time must be within the last 2 hours or the next 7 days")
    frequency = dto["frequency"]
    prn = frequency == "PRN"
    days = None if dto.get("durationDays") is None else int(dto["durationDays"])
    if prn and days:
        raise ApiError(422, "A PRN order has no fixed duration. Stop it when it is no longer"
                            " needed.")
    override = common.trimmed(dto.get("overrideReason"))
    with engine.connect() as conn:
        medicine = _medicine(conn, tenant, dto["medicineId"])
        safety, _ = _evaluate(conn, tenant, admission, medicine)
        if safety["requiresOverride"] and len(override or "") < 5:
            raise ApiError(422, "This order has a safety alert. Give a reason to place it anyway.")
        zone = clinic_zone(conn, tenant)
        visit = repo.open_doctor_visit(conn, tenant, admission_id, user.id)
    end = rules.course_end(_aware(start), days, None)

    with engine.begin() as conn:
        draft = claim_ai_draft(conn, user, dto.get("aiDraftId"), admission_id, DRAFT_USES)
        order = _new_order(conn, user, admission, now, draft, {
            "visitId": visit["id"] if visit else None, "orderType": "Medication",
            "priority": dto.get("priority") or "Routine", "startAt": start, "instruction": None})
        repo.insert_medication(conn, {
            "tenantId": tenant, "orderId": order["id"], "medicineId": medicine["id"],
            "medicineName": medicine["name"], "genericName": medicine["genericName"],
            "doseAmount": dto["doseAmount"], "doseUnit": dto["doseUnit"], "route": dto["route"],
            "frequency": frequency, "durationDays": days, "isPrn": prn,
            "prnIndication": (dto.get("prnIndication") or "").strip() if prn else None,
            "indication": common.trimmed(dto.get("indication")),
            "instructions": common.trimmed(dto.get("instructions")),
            "isHighAlert": safety["isHighAlert"], "overrideReason": override,
            "safetyFlags": {
                "allergies": safety["allergies"],
                "interactions": [{"severity": f["severity"], "effect": f["effect"]}
                                 for f in safety["interactions"]],
                "duplicates": safety["duplicates"]}})
        generated = _generate(conn, order["id"], frequency, _aware(start), _aware(start),
                              rules.generation_limit(_aware(now), end), zone)
        common.audit(conn, request, user, "CREATE", "ipd_order", order["id"], new={
            "admissionId": admission_id, "orderType": "Medication", "medicineId": medicine["id"],
            "medicineName": medicine["name"], "frequency": frequency,
            "dosesScheduled": generated, "overridden": safety["requiresOverride"]})
    return _order_dto(request, user, order["id"])


def place_instruction(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    engine = _engine(request)
    with engine.connect() as conn:
        admission = _admission(conn, request, user, admission_id, True)
    instruction = dto["instruction"].strip()
    if len(instruction) < 3:
        raise ApiError(422, "Write the instruction")
    now = common.now()
    with engine.begin() as conn:
        draft = claim_ai_draft(conn, user, dto.get("aiDraftId"), admission_id, DRAFT_USES)
        order = _new_order(conn, user, admission, now, draft, {
            "visitId": None, "orderType": dto["orderType"],
            "priority": dto.get("priority") or "Routine", "startAt": now,
            "instruction": instruction})
        common.audit(conn, request, user, "CREATE", "ipd_order", order["id"],
                     new={"admissionId": admission_id, "orderType": dto["orderType"]})
    return _order_dto(request, user, order["id"])


# -- lab orders --

def place_lab(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    """The lab gets a real order; the admission gets the order and a charge per test."""
    engine, tenant = _engine(request), user.tenant_id
    ids = [i for i in dict.fromkeys(t.strip() for t in dto["testIds"]) if i]
    with engine.connect() as conn:
        admission = _admission(conn, request, user, admission_id, True)
        tests = repo.lab_tests_by_ids(conn, tenant, ids)
        if len(tests) != len(ids):
            raise ApiError(422, "One of the tests is not in the lab test list or is no longer"
                                " active")
        if repo.final_bill_issued(conn, admission["id"]):
            raise common.conflict("The final bill has been issued. Cancel it to order more tests.")

    priority = dto.get("priority") or "Routine"
    clinical = (dto.get("clinicalInfo") or "").strip()
    lab = lab_orders.create(engine, user, {
        "patientId": admission["patientId"], "doctorId": admission["doctorId"],
        "branchId": admission["branchId"], "admissionId": admission["id"],
        "priority": priority, "tests": [{"testId": t["id"]} for t in tests],
        "paymentStatus": "Pending", "clinicalNotes": clinical or None})

    now = common.now()
    now = now.replace(microsecond=now.microsecond // 1000 * 1000)
    try:
        with engine.begin() as conn:
            repo.lock_admission(conn, admission["id"])
            day = _aware(now).astimezone(clinic_zone(conn, tenant)).date()
            order = _new_order(conn, user, admission, now, None, {
                "visitId": None, "orderType": "Lab", "priority": priority, "startAt": now,
                "instruction": ", ".join(t["name"] for t in tests)[:1000]})
            repo.insert_investigation(conn, {
                "tenantId": tenant, "orderId": order["id"], "labOrderId": lab["id"],
                "tests": [{"testId": t["id"], "name": t["name"], "shortName": t["shortName"],
                           "price": _number(t["price"])} for t in tests],
                "clinicalInfo": clinical or None, "createdAt": now})
            for test in tests:
                repo.insert_charge(conn, {
                    "tenantId": tenant, "branchId": admission["branchId"],
                    "admissionId": admission["id"], "patientId": admission["patientId"],
                    "chargeType": "Lab", "sourceType": "ipd_lab",
                    "sourceKey": f"{lab['id']}:{test['id']}",
                    "description": f"Lab: {test['name']}"[:255], "qty": 1, "rate": test["price"],
                    "gstPercent": 0, "amount": test["price"], "taxAmount": 0,
                    "serviceDate": day, "status": "Posted", "billId": None, "reversalOf": None,
                    "postedByUserId": user.id, "postedAt": now, "createdAt": now,
                    "note": f"Lab order {lab['id']}"})
            common.audit(conn, request, user, "CREATE", "ipd_order", order["id"], new={
                "admissionId": admission["id"], "orderType": "Lab", "labOrderId": lab["id"],
                "tests": len(tests)})
    except Exception:
        try:
            lab_orders.set_status(engine, user, lab["id"], "Cancelled")
        except Exception as error:
            logger.error("Could not cancel lab order %s after a failed IPD order: %s", lab["id"],
                         type(error).__name__)
        raise
    return _order_dto(request, user, order["id"])


# -- hold, resume, stop --

def _stop_lab_order(request: Request, user: User, order_id: str, reason: str) -> None:
    """Cancels the order in the lab, then reverses its charges."""
    tenant = user.tenant_id
    with _engine(request).connect() as conn:
        link = repo.find_investigation(conn, tenant, order_id)
        if not link:
            raise not_found("Lab order not found")
        order = _find_order(conn, tenant, order_id)
        _admission(conn, request, user, order["admissionId"], True)
        if order["status"] != "Active":
            raise common.conflict(f"An order that is {order['status']} cannot be stopped")
        lab = repo.lab_order_status(conn, tenant, link["labOrderId"])
        if not lab:
            raise not_found("Lab order not found")
        if lab["status"] != "Pending":
            raise common.conflict(
                f"The lab has already started on this order ({lab['status']}), so it cannot be"
                " stopped here. Speak to the lab.")
        if repo.billed_lab_charge(conn, tenant, order["admissionId"], f"{link['labOrderId']}:"):
            raise common.conflict("These tests are on an issued bill. Cancel the bill first.")

    lab_orders.set_status(_engine(request), user, link["labOrderId"], "Cancelled")
    now = common.now()
    now = now.replace(microsecond=now.microsecond // 1000 * 1000)
    with _engine(request).begin() as conn:
        repo.lock_admission(conn, order["admissionId"])
        for charge in repo.lab_charges(conn, tenant, order["admissionId"],
                                       f"{link['labOrderId']}:"):
            repo.insert_charge(conn, {
                **{k: charge[k] for k in ("tenantId", "branchId", "admissionId", "patientId",
                                          "chargeType", "rate", "gstPercent", "serviceDate")},
                "sourceType": None, "sourceKey": None,
                "description": f"Reversal: {charge['description']}"[:255],
                "qty": -charge["qty"], "amount": -charge["amount"],
                "taxAmount": -charge["taxAmount"], "status": "Posted", "billId": None,
                "reversalOf": charge["id"], "postedByUserId": user.id, "postedAt": now,
                "createdAt": now, "note": "Lab order stopped"})
        current = _find_order(conn, tenant, order_id)
        repo.update_order(conn, current, {
            "status": "Stopped", "stopAt": now if now > current["startAt"] else None,
            "statusHistory": [*current["statusHistory"],
                              _history("Stopped", user.id, now, reason)]})
        common.audit(conn, request, user, "STATUS_CHANGE", "ipd_order", order_id,
                     old={"status": "Active"},
                     new={"status": "Stopped", "labOrderId": link["labOrderId"],
                          "orderType": "Lab"})


def change_status(request: Request, user: User, order_id: str, to: str,
                  reason: str | None) -> dict:
    engine, tenant = _engine(request), user.tenant_id
    with engine.connect() as conn:
        kind = _find_order(conn, tenant, order_id)
        if kind and kind["orderType"] == "Lab":
            if to != "Stopped":
                raise common.conflict("A lab order can only be stopped, not held or resumed")
            _admission(conn, request, user, kind["admissionId"], True)
    if kind and kind["orderType"] == "Lab":
        _stop_lab_order(request, user, order_id, reason)
        return _order_dto(request, user, order_id)

    with engine.begin() as conn:
        order = _find_order(conn, tenant, order_id, lock=True)
        if not order:
            raise not_found("Order not found")
        _admission(conn, request, user, order["admissionId"], True)
        previous = order["status"]
        if to not in rules.TRANSITIONS.get(previous, ()):
            raise common.conflict(f"An order that is {previous} cannot be {to}")
        now = common.now()
        changes = {"status": to, "statusHistory": [
            *order["statusHistory"], _history(to, user.id, now, reason)]}
        if to == "Stopped":
            changes["stopAt"] = now if now > order["startAt"] else None
        order = repo.update_order(conn, order, changes)

        cancelled = generated = 0
        if to in ("Held", "Stopped"):
            cancelled = repo.cancel_pending_doses(conn, order_id)
        else:
            med = repo.order_medication(conn, tenant, order_id)
            if med and not med["isPrn"]:
                start = _aware(order["startAt"])
                stop = _aware(order["stopAt"]) if order["stopAt"] else None
                end = rules.course_end(start, med["durationDays"], stop)
                generated = _generate(
                    conn, order_id, med["frequency"], start, _aware(now),
                    rules.generation_limit(_aware(now), end), clinic_zone(conn, tenant))
        common.audit(conn, request, user, "STATUS_CHANGE", "ipd_order", order_id,
                     old={"status": previous},
                     new={"status": to, "admissionId": order["admissionId"],
                          "dosesCancelled": cancelled, "dosesScheduled": generated})
    return _order_dto(request, user, order_id)


def record_prn_dose(request: Request, user: User, order_id: str, dto: dict) -> dict:
    reason = dto["reason"].strip()
    if len(reason) < 3:
        raise ApiError(422, "Say why it is being given")
    tenant = user.tenant_id
    with _engine(request).begin() as conn:
        order = _find_order(conn, tenant, order_id, lock=True)
        if not order:
            raise not_found("Order not found")
        admission = _admission(conn, request, user, order["admissionId"], True)
        med = repo.order_medication(conn, tenant, order_id)
        if not med or not med["isPrn"]:
            raise common.conflict("This is not a PRN order")
        if order["status"] != "Active":
            raise common.conflict(f"This order is {order['status']}")
        now = common.now()
        given = not med["isHighAlert"]
        dose = repo.insert_dose(conn, {
            "tenantId": tenant, "branchId": admission["branchId"],
            "admissionId": admission["id"], "patientId": admission["patientId"],
            "orderId": order_id, "medicineId": med["medicineId"],
            "medicationName": med["medicineName"], "route": med["route"],
            "doseAmount": med["doseAmount"], "doseUnit": med["doseUnit"], "isPrn": True,
            "isHighAlert": med["isHighAlert"], "scheduledAt": now,
            "status": "Administered" if given else "Pending",
            "administeredByUserId": user.id if given else None,
            "administeredAt": now if given else None, "notes": reason,
            "createdByUserId": user.id, "createdAt": now})
        common.audit(conn, request, user, "CREATE", "ipd_medication_dose", dose["id"], new={
            "admissionId": admission["id"], "orderId": order_id, "prn": True,
            "status": dose["status"]})
    return {"doseId": dose["id"], "status": dose["status"]}


# -- the hourly top-up of the dose chart --

def extend_schedules(engine, now: datetime | None = None) -> dict:
    now = now or common.now()
    with engine.connect() as conn:
        due = repo.schedulable_orders(conn)
    added = completed = 0
    for row in due:
        try:
            start = _aware(row["startAt"])
            stop = _aware(row["stopAt"]) if row["stopAt"] else None
            end = rules.course_end(start, row["durationDays"], stop)
            with engine.begin() as conn:
                added += _generate(
                    conn, row["orderId"], row["frequency"], start, _aware(now),
                    rules.generation_limit(_aware(now), end),
                    clinic_zone(conn, row["tenantId"]))
                if end and end <= _aware(now) and not repo.pending_dose(conn, row["orderId"]):
                    repo.complete_order(conn, row["orderId"], json.dumps(
                        [_history("Completed", "system", now, "Course complete")]))
                    completed += 1
        except Exception as error:
            logger.error("Could not extend the chart for order %s: %s", row["orderId"],
                         type(error).__name__)
    return {"ordersChecked": len(due), "dosesAdded": added, "ordersCompleted": completed}
