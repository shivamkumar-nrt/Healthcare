"""Diet and nutrition. Port of ipd-diet.service.ts and ipd-diet.ts."""

import math
import re
from datetime import UTC

from fastapi import Request
from sqlalchemy.exc import IntegrityError

from app.core import ipd_second as db
from app.common.guards.auth import User
from app.core.branches import allowed_branch_ids
from app.common.filters.errors import bad_request, not_found
from app.core.iso_dates import parse
from app.common.interceptors.response import iso_utc
from app.modules.appointments.repository import appointments_repository as records
from app.modules.ipd_billing.service.ipd_billing_money_service import add_days
from app.modules.ipd_diet.repository import ipd_diet_repository as repo
from app.modules.ipd_diet.entity.ipd_diet_entity import (  # noqa: F401
    CHART_DAYS, EATING, LIMITS, MEALS, STANDARD_DIETS)

def _clean(value: str | None) -> str | None:
    return (value or "").strip() or None


def normalize_code(code: str) -> str:
    return re.sub(r"[\s-]+", "_", code.strip().upper())


def type_problem(code: str, name: str) -> str | None:
    if not re.fullmatch(r"[A-Z][A-Z0-9_]{1,31}", code, re.ASCII):
        return ("The code must start with a letter and use only letters, digits and underscores"
                " (2 to 32 characters).")
    if code == "NBM" or code in [c for c, _, _ in STANDARD_DIETS]:
        return f"{code} is one of the standard diets already; choose another code."
    return None if name.strip() else "Give the diet a name."


def order_problem(dto: dict, until, now) -> str | None:
    def outside(key):
        value, (low, high) = dto.get(key), LIMITS[key]
        return value is not None and (value != int(value) or value < low or value > high)

    def fluid():
        low, high = LIMITS["fluidLimitMl"]
        return f"The fluid limit must be a whole number from {low} to {high} ml."

    code, reason = dto.get("dietCode"), dto.get("nbmReason")
    if dto["route"] == "NBM":
        if not reason or len(reason.strip()) < 3:
            return "Say why the patient is nil by mouth (for example, fasting for surgery)."
        if code and normalize_code(code) != "NBM":
            return "A nil by mouth order has no diet. Leave the diet empty."
        if dto.get("consistency") or dto.get("caloriesKcal") or dto.get("proteinG"):
            return "A nil by mouth order has no consistency or nutrition targets."
        if until and until <= now:
            return "The time nil by mouth ends must be in the future."
        return fluid() if outside("fluidLimitMl") else None
    if not code or not code.strip():
        return "Choose a diet."
    if normalize_code(code) == "NBM":
        return 'To stop food by mouth, choose the route "Nil by mouth".'
    if reason or until:
        return "Only a nil by mouth order has a fasting reason or end time."
    if dto["route"] == "Tube" and dto.get("consistency") not in (None, "", "Liquid"):
        return "A tube feed is always liquid."
    if outside("caloriesKcal"):
        return "The calorie target must be a whole number from 1 to 6000 kcal."
    if outside("proteinG"):
        return "The protein target must be a whole number from 1 to 400 g."
    return fluid() if outside("fluidLimitMl") else None


def meal_problem(dto: dict, today: str, route: str | None) -> str | None:
    day, outcome = dto["mealDate"], dto["outcome"]
    if day > today:
        return "A meal cannot be charted before it is served."
    if day < add_days(today, -2):
        return "Meals can only be charted for the last 2 days."
    note = (dto.get("note") or "").strip()
    if route == "NBM" and outcome in EATING:
        return ("This patient is nil by mouth. Chart the meal as withheld, or change the diet"
                " order first.")
    if outcome == "Withheld" and route != "NBM" and len(note) < 3:
        return "Say why the meal was withheld."
    if outcome == "Missed" and len(note) < 3:
        return "Say why the meal was missed (for example, in theatre)."
    return None


def _meal_order(meal: dict) -> tuple:
    return str(meal["mealDate"]), MEALS.index(meal["meal"])


def warnings(active_admission: bool, admitted, active: dict | None, meals: list, now) -> list:
    if not active_admission:
        return []
    if not active:
        if (now - admitted).total_seconds() / 3600 >= 6:
            return ["No diet has been ordered for this patient. The kitchen does not know what to"
                    " send."]
        return []
    if active["route"] == "NBM":
        if active["nbmUntil"] and active["nbmUntil"] <= now:
            return ["Nil by mouth was due to end. Restart a diet or renew the order."]
        hours = math.floor((now - active["orderedAt"]).total_seconds() / 3600)
        if hours >= 24:
            return [f"Nil by mouth for {hours} hours. Review how the patient is being fed."]
        return []
    run = 0
    for meal in sorted(meals, key=_meal_order, reverse=True):
        if meal["outcome"] in ("Withheld", "Missed"):
            continue
        if meal["outcome"] not in ("Little", "Refused"):
            break
        run += 1
    if run >= 2:
        return [f"Ate little or refused the last {run} meals. Tell the doctor or dietician."]
    return []


def _engine(request: Request):
    return request.app.state.engine


def _type_dto(row: dict) -> dict:
    return {"id": str(row["id"]), "code": row["code"], "name": row["name"],
            "description": row["description"], "standard": False, "isActive": row["isActive"]}


def _order_dto(row: dict, names: dict) -> dict:
    ended = row["endedByUserId"]
    return {
        "id": str(row["id"]), "admissionId": str(row["admissionId"]),
        **{k: row[k] for k in ("dietCode", "dietName", "route", "consistency", "caloriesKcal",
                               "proteinG", "fluidLimitMl", "restrictions", "instructions",
                               "nbmReason")},
        "nbmUntil": iso_utc(row["nbmUntil"]), "status": row["status"],
        "orderedByName": names.get(str(row["orderedByUserId"]), "Staff"),
        "orderedAt": iso_utc(row["orderedAt"]),
        "endedByName": names.get(str(ended), "Staff") if ended else None,
        "endedAt": iso_utc(row["endedAt"]), "endReason": row["endReason"],
    }


def _meal_dto(row: dict, names: dict, diets: dict) -> dict:
    order = str(row["dietOrderId"]) if row["dietOrderId"] else None
    return {
        "id": str(row["id"]), "mealDate": str(row["mealDate"]), "meal": row["meal"],
        "outcome": row["outcome"], "note": row["note"], "dietOrderId": order,
        "dietName": diets.get(order) if order else None,
        "recordedByName": names.get(str(row["recordedByUserId"]), "Staff"),
        "recordedAt": iso_utc(row["recordedAt"]),
    }


def list_types(request: Request, user: User, include_all: bool) -> list:
    with _engine(request).connect() as conn:
        custom = repo.list_types(conn, user.tenant_id, include_all)
    standard = [{"id": None, "code": code, "name": name, "description": description,
                 "standard": True, "isActive": True}
                for code, name, description in STANDARD_DIETS]
    return standard + [_type_dto(row) for row in custom]


def _find_type(conn, tenant: str, type_id: str) -> dict:
    found = repo.find_type(conn, tenant, type_id)
    if not found:
        raise not_found("Diet not found")
    return found


def upsert_type(request: Request, user: User, dto: dict) -> dict:
    code = normalize_code(dto["code"])
    problem = type_problem(code, dto["name"])
    if problem:
        raise bad_request(problem)
    values = {"code": code, "name": dto["name"].strip(),
              "description": _clean(dto.get("description"))}
    type_id = dto.get("id")
    try:
        with _engine(request).begin() as conn:
            before = None
            if type_id:
                existing = _find_type(conn, user.tenant_id, type_id)
                before = {k: existing[k] for k in values}
                existing["updatedByUserId"] = str(existing["updatedByUserId"])
                repo.save_type(conn, existing, {**values, "updatedByUserId": user.id})
                saved = str(existing["id"])
            else:
                saved = repo.insert_type(conn, {
                    "tenantId": user.tenant_id, "isActive": True, "createdByUserId": user.id,
                    "updatedByUserId": user.id, **values})
            db.audit(conn, request, user, "UPDATE" if type_id else "CREATE", "ipd_diet_type",
                     saved, values, before)
            return _type_dto(_find_type(conn, user.tenant_id, saved))
    except IntegrityError as error:
        if getattr(error.orig, "pgcode", None) == "23505":
            raise db.conflict("Another diet already uses this code.") from None
        raise


def retire_type(request: Request, user: User, type_id: str) -> dict:
    with _engine(request).begin() as conn:
        found = _find_type(conn, user.tenant_id, type_id)
        if found["isActive"]:
            found["updatedByUserId"] = str(found["updatedByUserId"])
            found = repo.save_type(conn, found,
                                   {"isActive": False, "updatedByUserId": user.id})
            db.audit(conn, request, user, "UPDATE", "ipd_diet_type", type_id,
                     {"isActive": False}, {"isActive": True})
        return _type_dto(found)


def _free_text(conn, tenant: str, admission_ids: list[str]) -> dict:
    found: dict = {}
    for row in repo.free_text_orders(conn, tenant, admission_ids):
        value = _clean(row["instruction"])
        if value:
            found.setdefault(str(row["admissionId"]), value)
    return found


def _orders(conn, tenant: str, admission_id: str) -> list[dict]:
    return repo.orders(conn, tenant, admission_id)


def _active(conn, tenant: str, admission_id: str) -> dict | None:
    return next((o for o in _orders(conn, tenant, admission_id) if o["status"] == "Active"), None)


def for_admission(request: Request, user: User, admission_id: str) -> dict:
    tenant = user.tenant_id
    with _engine(request).connect() as conn:
        admission = db.admission_in_branch(conn, user, admission_id)
        today = records.zoned_now(records.time_zone(conn, tenant))[0]
        orders = _orders(conn, tenant, admission["id"])
        meals = repo.meals_since(conn, tenant, admission["id"], add_days(today, -(CHART_DAYS - 1)))
        free = _free_text(conn, tenant, [admission["id"]])
        allergies = repo.patient_allergies(conn, admission["patientId"])
        meals.sort(key=_meal_order)
        names = db.staff_names(conn, [*(o["orderedByUserId"] for o in orders),
                                      *(o["endedByUserId"] for o in orders),
                                      *(m["recordedByUserId"] for m in meals)])
    active = next((o for o in orders if o["status"] == "Active"), None)
    diets = {str(o["id"]): o["dietName"] for o in orders}
    return {
        "active": _order_dto(active, names) if active else None,
        "history": [_order_dto(o, names) for o in orders],
        "meals": [_meal_dto(m, names, diets) for m in meals],
        "today": today,
        "warnings": warnings(admission["status"] == "Active", admission["admittedOn"], active,
                             meals, db.utc_now()),
        "canChange": admission["status"] == "Active",
        "freeTextInstruction": free.get(admission["id"]),
        "allergies": allergies or [],
    }


def _resolve_diet(conn, tenant: str, dto: dict) -> tuple[str, str]:
    if dto["route"] == "NBM":
        return "NBM", "Nil by mouth"
    code = normalize_code(dto.get("dietCode") or "")
    for standard, name, _ in STANDARD_DIETS:
        if standard == code:
            return standard, name
    custom = repo.active_custom_type(conn, tenant, code)
    if not custom:
        raise bad_request("That diet is not on the clinic’s diet list.")
    return custom["code"], custom["name"]


def _lock(conn, admission_id: str) -> None:
    repo.lock_admission(conn, admission_id)

def order(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    tenant, now = user.tenant_id, db.utc_now()
    until = None
    if dto.get("nbmUntil"):
        try:
            until = parse(dto["nbmUntil"]).astimezone(UTC).replace(tzinfo=None)
        except ValueError:
            raise bad_request("The time nil by mouth ends is not a date.") from None
    problem = order_problem(dto, until, now)
    if problem:
        raise bad_request(problem)
    with _engine(request).connect() as conn:
        admission = db.admission_in_branch(conn, user, admission_id)
        code, name = _resolve_diet(conn, tenant, dto)
    route = dto["route"]
    nbm = route == "NBM"
    with _engine(request).begin() as conn:
        _lock(conn, admission["id"])
        status = repo.admission_status(conn, admission["id"])
        if status != "Active":
            raise bad_request("A diet can only be ordered while the patient is admitted.")
        current = _active(conn, tenant, admission["id"])
        if current:
            repo.save_order(conn, current,
                            {"status": "Replaced", "endedAt": now, "endedByUserId": user.id})
        consistency = None if nbm else "Liquid" if route == "Tube" else (
            dto.get("consistency") or "Regular")
        created = repo.insert_order(conn, {
            "tenantId": tenant, "branchId": admission["branchId"],
            "admissionId": admission["id"], "patientId": admission["patientId"],
            "dietCode": code, "dietName": name, "route": route, "consistency": consistency,
            "caloriesKcal": None if nbm else dto.get("caloriesKcal"),
            "proteinG": None if nbm else dto.get("proteinG"),
            "fluidLimitMl": dto.get("fluidLimitMl"),
            "restrictions": _clean(dto.get("restrictions")),
            "instructions": _clean(dto.get("instructions")),
            "nbmReason": _clean(dto.get("nbmReason")) if nbm else None,
            "nbmUntil": until if nbm else None, "status": "Active", "orderedByUserId": user.id,
            "orderedAt": now})
        if current:
            repo.link_replaced(conn, current["id"], created)
        db.audit(conn, request, user, "CREATE", "ipd_diet_order", created,
                 {"admissionId": admission["id"], "dietCode": code, "route": route,
                  "consistency": consistency},
                 {"replacedOrderId": str(current["id"]), "dietCode": current["dietCode"]}
                 if current else None)
        saved = repo.order_by_id(conn, created)
        names = db.staff_names(conn, [user.id])
    return _order_dto(saved, names)


def stop(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    with _engine(request).connect() as conn:
        admission = db.admission_in_branch(conn, user, admission_id)
    reason = dto["reason"].strip()
    if len(reason) < 3:
        raise bad_request("Say why the diet is stopped.")
    with _engine(request).begin() as conn:
        _lock(conn, admission["id"])
        current = _active(conn, user.tenant_id, admission["id"])
        if not current:
            raise not_found("There is no diet in force to stop.")
        stopped = repo.save_order(conn, current, {
            "status": "Stopped", "endedAt": db.utc_now(), "endedByUserId": user.id,
            "endReason": reason})
        db.audit(conn, request, user, "UPDATE", "ipd_diet_order", str(current["id"]),
                 {"status": "Stopped", "reason": reason}, {"status": "Active"})
        names = db.staff_names(conn, [stopped["orderedByUserId"], user.id])
    return _order_dto(stopped, names)


def record_meal(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    tenant = user.tenant_id
    with _engine(request).connect() as conn:
        admission = db.admission_in_branch(conn, user, admission_id)
        if admission["status"] != "Active":
            raise bad_request("Meals can only be charted while the patient is admitted.")
        today = records.zoned_now(records.time_zone(conn, tenant))[0]
        active = _active(conn, tenant, admission["id"])
    problem = meal_problem(dto, today, active["route"] if active else None)
    if problem:
        raise bad_request(problem)
    try:
        with _engine(request).begin() as conn:
            existing = repo.find_meal(conn, tenant, admission["id"], dto["mealDate"], dto["meal"])
            values = {"outcome": dto["outcome"], "note": _clean(dto.get("note")),
                      "dietOrderId": str(active["id"]) if active else None,
                      "recordedByUserId": user.id, "recordedAt": db.utc_now()}
            if existing:
                repo.save_meal(conn, existing, values)
                saved = str(existing["id"])
            else:
                saved = repo.insert_meal(conn, {
                    "tenantId": tenant, "branchId": admission["branchId"],
                    "admissionId": admission["id"], "patientId": admission["patientId"],
                    "mealDate": dto["mealDate"], "meal": dto["meal"], **values})
            db.audit(conn, request, user, "UPDATE" if existing else "CREATE", "ipd_diet_meal",
                     saved, {"mealDate": dto["mealDate"], "meal": dto["meal"],
                             "outcome": values["outcome"], "note": values["note"]},
                     {"outcome": existing["outcome"], "note": existing["note"]}
                     if existing else None)
            row = repo.meal_by_id(conn, saved)
            names = db.staff_names(conn, [user.id])
    except IntegrityError as error:
        if getattr(error.orig, "pgcode", None) == "23505":
            raise db.conflict("Someone has just charted this meal. Reload and check it.") from None
        raise
    diets = {str(active["id"]): active["dietName"]} if active else {}
    return _meal_dto(row, names, diets)


def _summary(rows: list) -> dict:
    tally: dict = {}
    nil = missing = 0
    for row in rows:
        if not row["route"] or not row["dietName"]:
            missing += 1
        elif row["route"] == "NBM":
            nil += 1
        else:
            key = (row["route"], row["dietName"])
            tally.setdefault(key, {"dietName": key[1], "route": key[0], "count": 0})["count"] += 1
    counts = sorted(tally.values(), key=lambda c: (-c["count"], db.locale_key(c["dietName"]),
                                                  db.locale_key(c["route"])))
    return {"counts": counts, "trays": sum(c["count"] for c in counts), "nilByMouth": nil,
            "noOrder": missing}


def kitchen_slip(request: Request, user: User, ward_id: str | None, meal: str | None) -> dict:
    tenant = user.tenant_id
    now = db.utc_now()
    with _engine(request).connect() as conn:
        date = records.zoned_now(records.time_zone(conn, tenant))[0]
        empty = {"generatedAt": iso_utc(now), "date": date, "meal": meal, "rows": [],
                 "counts": [], "trays": 0, "nilByMouth": 0, "noOrder": 0}
        branches = allowed_branch_ids(conn, user, db.active_branch(request))
        admissions = repo.active_admissions(conn, tenant, [str(b) for b in branches])
        if ward_id:
            admissions = [a for a in admissions if str(a["wardId"]) == ward_id]
        if not admissions:
            return empty
        ids = [str(a["id"]) for a in admissions]
        orders = {str(o["admissionId"]): o for o in repo.active_orders(conn, tenant, ids)}
        patients = {str(p["id"]): p for p in repo.patients_with_allergies(
            conn, [str(a["patientId"]) for a in admissions])}
        free = _free_text(conn, tenant, ids)

    lines = []
    for admission in admissions:
        aid = str(admission["id"])
        order_row = orders.get(aid) or {}
        patient = patients.get(str(admission["patientId"])) or {}
        lines.append({
            "admissionId": aid, "admissionNumber": admission["admissionNumber"],
            "patientName": patient.get("fullName", "Patient"),
            "wardId": str(admission["wardId"]) if admission["wardId"] else None,
            "wardName": admission["wardName"], "bedNumber": admission["bedNumber"],
            **{k: order_row.get(k) for k in ("route", "dietName", "consistency", "fluidLimitMl",
                                             "restrictions", "instructions", "nbmReason")},
            "allergies": patient.get("allergies") or [],
            "freeTextInstruction": None if order_row else free.get(aid),
        })
    lines.sort(key=lambda r: (
        db.locale_key("~" if r["wardName"] is None else r["wardName"]),
        db.locale_key("~" if r["bedNumber"] is None else r["bedNumber"], numeric=True),
        db.locale_key(r["patientName"])))
    return {**empty, "rows": lines, **_summary(lines)}
