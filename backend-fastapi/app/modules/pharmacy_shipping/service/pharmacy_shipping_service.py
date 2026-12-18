"""Port of pharmacy.shipping.service.ts, pharmacy.shipping.ts and its mapper."""

import logging
import re
from datetime import UTC, date, datetime, timedelta
from urllib.parse import quote

from app.core.branches import assert_branch_allowed
from app.common.filters.errors import ApiError, bad_request, not_found
from app.core.pharmacy_common import entity, journal, num
from app.core.pharmacy_core2 import read, write
from app.core.pharmacy_outbound import send_and_log
from app.core.pharmacy_scope import scoped_query
from app.core.pharmacy_values import round2
from app.modules.pharmacy_shipping.repository import pharmacy_shipping_repository as repo
from app.modules.pharmacy_shipping.entity.pharmacy_shipping_entity import (
    ACTIVE, LABELS, MONTHS, PROBE, SHIPMENT_LIMIT, TEMPLATES, TRANSITIONS)

logger = logging.getLogger("klinivate")

def today() -> str:
    return (datetime.now(UTC) + timedelta(minutes=330)).date().isoformat()


def template_problem(template) -> str | None:
    value = str(template or "").strip()
    if not value:
        return "Enter the tracking URL template."
    if len(value) > 500:
        return "The tracking URL template is too long (500 characters at most)."
    if "{awb}" not in value:
        return ("The tracking URL template must contain {awb} where the AWB number goes, e.g."
                " https://courier.example/track?awb={awb}.")
    others = [t for t in re.findall(r"\{[^}]*\}", value) if t != "{awb}"]
    if others:
        return f"Only {{awb}} can be filled in; remove {', '.join(dict.fromkeys(others))}."
    invalid = "The tracking URL template is not a valid web address."
    found = re.match(r"([a-zA-Z][a-zA-Z0-9+.\-]*):(.*)\Z", value.replace("{awb}", PROBE), re.S)
    if not found:
        return invalid
    scheme = found[1].lower()
    netloc = re.split(r"[/?#\\]", found[2].lstrip("/\\"), maxsplit=1)[0]
    userinfo, _, hostport = netloc.rpartition("@")
    host, _, port = hostport.partition(":")
    if scheme in ("http", "https") and (not host or re.search(r'[\s<>^|%"`{}\[\]]', host)
                                        or (port and not (port.isdigit() and int(port) < 65536))):
        return invalid
    if scheme != "https":
        return "The tracking URL must start with https://."
    if userinfo.strip(":"):
        return "The tracking URL must not contain a user name or password."
    if not host or "." not in host:
        return "The tracking URL needs a full site name, e.g. www.courier.com."
    if PROBE in host.upper():
        return "{awb} cannot be part of the site name; put it in the path or after ?."
    return None


def tracking_url(template, awb) -> str | None:
    value = str(awb or "").strip()
    if not value or template_problem(template):
        return None
    return str(template).strip().replace("{awb}", quote(value, safe="-_.!~*'()"))


def courier_dto(row) -> dict:
    seen = entity(row)
    return {k: seen[k] for k in ("id", "name", "code", "trackingUrlTemplate", "contactPhone",
                                 "supportsCod", "active", "notes", "createdAt", "updatedAt")}


def shipment_dto(row, courier, day: str) -> dict:
    seen = entity(row)
    mode = row["mode"] or "rider"
    name = courier["name"] if courier and courier.get("name") is not None else row["courier"]
    out = {k: seen[k] for k in ("id", "code", "branchId", "saleId", "patientId", "recipientName",
                                "recipientPhone", "address", "pincode", "status")}
    out |= {"mode": mode, "courierId": seen["courierId"], "courierName": name}
    out |= {k: seen[k] for k in ("awbNumber", "shipmentStatus", "shippedAt", "shipmentUpdatedAt",
                                 "expectedBy", "deliveredAt", "packageWeightGrams",
                                 "packageCount")}
    charge = row["shippingCharge"]
    out |= {"shippingCharge": None if charge is None else round2(num(charge)),
            "codAmount": round2(num(row["codAmount"])), "codCollected": bool(row["codCollected"]),
            "failureReason": row["failureReason"], "attemptCount": row["attemptCount"] or 0,
            "trackingUrl": tracking_url(courier["trackingUrlTemplate"], row["awbNumber"])
            if mode == "courier" and courier else None,
            "overdue": bool(row["expectedBy"] and row["shipmentStatus"] in ACTIVE
                            and str(row["expectedBy"])[:10] < day),
            "createdAt": seen["createdAt"], "updatedAt": seen["updatedAt"]}
    return out


# ------------------------------------------------------------------ courier master

def list_couriers(conn, tenant, query) -> list:
    term = (query.get("search") or "").strip()
    return [courier_dto(r) for r in
            repo.list_couriers(conn, tenant, query.get("includeInactive"), term)]


def _check_template(template: str) -> None:
    problem = template_problem(template)
    if problem:
        raise bad_request(problem)


def _code_free(conn, tenant, code, except_id=None) -> None:
    if repo.code_taken(conn, tenant, code, except_id):
        raise ApiError(409, f"A courier with code {code} already exists.")


def _snapshot(row) -> dict:
    return {k: row[k] for k in ("name", "code", "trackingUrlTemplate", "supportsCod", "active")}


def _courier(conn, tenant, row_id) -> dict:
    row = repo.find_courier(conn, tenant, row_id)
    if not row:
        raise not_found("Courier not found")
    return row


def _clean(value) -> str | None:
    return (value or "").strip() or None


def create_courier(conn, request, user, body) -> dict:
    _check_template(body["trackingUrlTemplate"])
    code = body["code"].strip().upper()
    _code_free(conn, user.tenant_id, code)
    row = repo.insert_courier(conn, {
        "tenantId": user.tenant_id, "name": body["name"].strip(), "code": code,
        "trackingUrlTemplate": body["trackingUrlTemplate"].strip(),
        "contactPhone": _clean(body.get("contactPhone")),
        "supportsCod": bool(body.get("supportsCod")),
        "active": body.get("active") is not False, "notes": _clean(body.get("notes")),
        "createdBy": user.id, "updatedBy": user.id})
    journal(conn, request, user, "CREATE", "pharmacy_courier", row["id"], None, _snapshot(row))
    return courier_dto(row)


def update_courier(conn, request, user, row_id, body) -> dict:
    row = _courier(conn, user.tenant_id, row_id)
    before, values = _snapshot(row), {}
    if "trackingUrlTemplate" in body:
        _check_template(body["trackingUrlTemplate"])
        values["trackingUrlTemplate"] = body["trackingUrlTemplate"].strip()
    if "code" in body:
        code = body["code"].strip().upper()
        if code != row["code"].upper():
            _code_free(conn, user.tenant_id, code, row["id"])
        values["code"] = code
    if "name" in body:
        values["name"] = body["name"].strip()
    for key in ("contactPhone", "notes"):
        if key in body:
            values[key] = _clean(body[key])
    for key in ("supportsCod", "active"):
        if key in body:
            values[key] = body[key]
    values["updatedBy"] = user.id
    if "updatedBy" in row and str(row["updatedBy"]) == user.id:
        del values["updatedBy"]
    repo.update_courier(conn, row, values)
    journal(conn, request, user, "UPDATE", "pharmacy_courier", row_id, before, _snapshot(row))
    return courier_dto(row)


def delete_courier(conn, request, user, row_id) -> dict:
    row = _courier(conn, user.tenant_id, row_id)
    holding = repo.count_parcels_in_transit(conn, user.tenant_id, row["id"])
    if holding:
        raise ApiError(409, f"{row['name']} still has {holding} parcel"
                            f"{'' if holding == 1 else 's'} in transit. Switch it off instead,"
                            " and remove it once they are settled.")
    repo.delete_courier(conn, user.tenant_id, row["id"])
    journal(conn, request, user, "DELETE", "pharmacy_courier", row_id, _snapshot(row), None)
    return {"id": str(row["id"])}


# ------------------------------------------------------------------ shipments

def list_shipments(conn, tenant, query) -> dict:
    day = today()
    fetched = repo.list_shipments(conn, tenant, query, day)
    couriers = repo.couriers_by_id(conn, tenant)
    rows = [shipment_dto(r, couriers.get(r["courierId"]), day) for r in fetched[:SHIPMENT_LIMIT]]
    counts = dict.fromkeys(("booked", "in_transit", "out_for_delivery", "delivered", "rto",
                            "lost", "overdue"), 0)
    for row in rows:
        if row["shipmentStatus"] in counts:
            counts[row["shipmentStatus"]] += 1
        counts["overdue"] += row["overdue"]
    return {"rows": rows, "counts": counts, "truncated": len(fetched) > SHIPMENT_LIMIT}


def _lock_delivery(conn, user, row_id) -> dict:
    row = repo.find_delivery(conn, user.tenant_id, row_id, lock=True)
    if not row:
        raise not_found("Delivery not found")
    if row["branchId"]:
        assert_branch_allowed(conn, user, str(row["branchId"]))
    return row


def _shipment_snapshot(row) -> dict:
    seen = entity(row)
    return {k: seen[k] for k in ("code", "status", "mode", "courierId", "awbNumber",
                                 "shipmentStatus", "expectedBy", "codCollected")}


def _refusals(lines, cod, courier) -> list[str]:
    def names(found):
        unique = list(dict.fromkeys(found))
        shown = ", ".join(unique[:5])
        return f"{shown} and {len(unique) - 5} more" if len(unique) > 5 else shown

    reasons = []
    cold = [x["name"] for x in lines if x["cold"]]
    if cold:
        reasons.append(f"Refrigerated items cannot go by courier ({names(cold)}). Send this bill"
                       " with your own rider.")
    scheduled = [x["name"] for x in lines
                 if (x["schedule"] or "").strip().upper() != "OTC"]
    if scheduled:
        reasons.append("Prescription-only (scheduled) medicines cannot go by courier"
                       f" ({names(scheduled)}). Send this bill with your own rider.")
    if cod > 0 and not courier["supportsCod"]:
        reasons.append(f"{courier['name']} is not set up to collect cash on delivery, and this"
                       " parcel has cash to collect. Choose a courier that collects COD, or take"
                       " payment first.")
    return reasons


def ship(conn, request, user, row_id, body) -> tuple:
    tenant = user.tenant_id
    awb = re.sub(r"\s+", "", body["awbNumber"].strip())
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9\-_/.]{2,59}", awb):
        raise bad_request("Enter the AWB as the courier printed it: 3 to 60 letters or digits"
                          " (- _ / . allowed).")
    expected = body.get("expectedBy")
    if expected and expected[:10] < today():
        raise bad_request("The expected delivery date is in the past.")
    row = _lock_delivery(conn, user, row_id)
    if row["status"] not in ("Pending", "Failed"):
        how = (f" with a courier (AWB {row['awbNumber'] or '—'})" if row["mode"] == "courier"
               else " with a rider")
        raise ApiError(409, f"{row['code']} is already out{how}. Mark it failed or returned first."
                       if row["status"] == "Dispatched" else
                       f"{row['code']} is {row['status'].lower()} and cannot be shipped.")
    courier = repo.find_courier(conn, tenant, body["courierId"])
    if not courier:
        raise not_found("Courier not found")
    if not courier["active"]:
        raise bad_request(f"{courier['name']} is switched off in the courier master.")
    if not tracking_url(courier["trackingUrlTemplate"], awb):
        raise bad_request(f"{courier['name']}'s tracking URL template is not usable. Fix it in"
                          " the courier master first.")
    if repo.awb_taken(conn, tenant, courier["id"], awb, row["id"]):
        raise ApiError(409, f"AWB {awb} is already on another {courier['name']} parcel. Check the"
                            " number on the label.")
    lines = repo.sale_lines(conn, row["saleId"])
    if not lines:
        raise bad_request("This bill has no items on it, so there is nothing to check for"
                          " courier. Send it with your own rider.")
    for line in lines:
        line["cold"] = bool(line["cold"]) if line["mid"] else True
    refusals = _refusals(lines, num(row["codAmount"]), courier)
    if refusals:
        raise bad_request(" ".join(refusals))
    before, now = _shipment_snapshot(row), datetime.now()
    weight, count = body.get("packageWeightGrams"), body.get("packageCount")
    charge = body.get("shippingCharge")
    repo.update_delivery(conn, row, {
        "mode": "courier", "courierId": courier["id"], "courier": courier["name"][:120],
        "trackingRef": awb[:80], "awbNumber": awb, "shipmentStatus": "booked",
        "status": "Dispatched", "dispatchedAt": now, "shippedAt": now, "shipmentUpdatedAt": now,
        "deliveredAt": None, "attemptCount": (row["attemptCount"] or 0) + 1,
        "expectedBy": date.fromisoformat(expected[:10]) if expected else None,
        "packageWeightGrams": None if weight is None else int(weight),
        "packageCount": None if count is None else int(count),
        "shippingCharge": None if charge is None else round2(charge)})
    journal(conn, request, user, "STATUS_CHANGE", "pharmacy_delivery", row_id, before,
            _shipment_snapshot(row))
    return row, courier


def move(conn, request, user, row_id, body) -> tuple:
    status, note = body["status"], (body.get("note") or "").strip()
    if status in ("rto", "lost") and not note:
        raise bad_request(
            "Say why it came back (refused, address not found, ...). The pattern in these reasons"
            " is what shows whether the problem is addresses or the courier." if status == "rto"
            else "Say what the courier reported. A lost parcel with no note cannot be claimed"
                 " against the courier.")
    row = _lock_delivery(conn, user, row_id)
    current = row["shipmentStatus"]
    if row["mode"] != "courier" or not current:
        raise ApiError(409, f"{row['code']} is not with a courier. Use Ship by courier first.")
    if status not in TRANSITIONS.get(current, ()):
        raise ApiError(409, f"{row['code']} is {LABELS[current][0]} and cannot be marked"
                            f" {LABELS[status][0]}.")
    courier = None
    if row["courierId"]:
        courier = repo.find_courier(conn, user.tenant_id, row["courierId"], deleted=True)
    before, now = _shipment_snapshot(row), datetime.now()
    values = {"shipmentStatus": status, "shipmentUpdatedAt": now,
              "status": {"delivered": "Delivered", "rto": "Failed", "lost": "Failed"}.get(
                  status, "Dispatched")}
    if status == "delivered":
        values |= {"deliveredAt": now, "codCollected": False}
    if status == "rto":
        values["failureReason"] = f"Returned to origin (RTO): {note}"[:1000]
    if status == "lost":
        values["failureReason"] = f"Lost in transit: {note}"[:1000]
    repo.update_delivery(conn, row, values)
    journal(conn, request, user, "STATUS_CHANGE", "pharmacy_delivery", row_id, before,
            _shipment_snapshot(row))
    return row, courier


def tracking_link(conn, user, row_id) -> dict:
    row = repo.find_delivery(conn, user.tenant_id, row_id)
    if not row:
        raise not_found("Delivery not found")
    if row["branchId"]:
        assert_branch_allowed(conn, user, str(row["branchId"]))
    if row["mode"] != "courier" or not row["courierId"] or not row["awbNumber"]:
        raise not_found(f"{row['code']} has not been shipped by courier.")
    courier = repo.find_courier(conn, user.tenant_id, row["courierId"], deleted=True)
    url = tracking_url(courier["trackingUrlTemplate"], row["awbNumber"]) if courier else None
    if not url:
        raise not_found("No tracking link can be built for this courier. Check its tracking URL"
                        " template.")
    return {"deliveryId": str(row["id"]), "awbNumber": row["awbNumber"],
            "courierName": courier["name"], "trackingUrl": url}


# ------------------------------------------------------------------ the patient message

def notify_patient(engine, user, row, courier, status) -> dict:
    def not_sent(reason):
        return {"status": "NOT_SENT", "channel": None, "reason": reason}

    if status not in ("booked", "out_for_delivery", "delivered"):
        return not_sent("not_notified_status")
    if not row["patientId"]:
        return not_sent("walk_in")
    try:
        with engine.connect() as conn:
            patient = repo.notice_patient(conn, user.tenant_id, row["patientId"])
        if not patient:
            return not_sent("patient_not_found")
        phone = patient["phone"] if patient["phone"] is not None else row["recipientPhone"]
        candidates, skipped = [], []
        for channel, address in (("whatsapp", phone), ("email", patient["email"])):
            if channel == "whatsapp" and not patient["whatsappConsent"]:
                skipped.append("no_consent")
            elif not (address or "").strip():
                skipped.append("missing_recipient")
            else:
                candidates.append((channel, address.strip()))
        preferred = str(patient["preferredChannel"] or "").strip().lower()
        candidates.sort(key=lambda c: c[0] != preferred)
        if not candidates:
            return not_sent(skipped[0] if skipped else "no_channel")
        language = "hi" if str(patient["preferredLanguage"] or "en").strip().lower() \
            .startswith("hi") else "en"
        with engine.connect() as conn:
            title, message = _message(conn, user.tenant_id, row, courier, status,
                                      patient["fullName"], language)
        last = not_sent("no_channel")
        for channel, address in candidates:
            state, reason = send_and_log(
                engine, user.tenant_id, "pharmacy_shipment_update", channel, title, message,
                template_key="shipment_update", user_id=user.id, entity_type="pharmacy_delivery",
                entity_id=row["id"], branch_id=row["branchId"], patient_id=patient["id"],
                source="pharmacy", phone=address if channel == "whatsapp" else None,
                email=address if channel == "email" else None)
            last = {"status": state, "channel": channel, "reason": reason}
            if state == "SENT":
                break
        return last
    except Exception as error:
        logger.warning("Shipment notice for %s failed: %s", row["code"], type(error).__name__)
        return {"status": "FAILED", "channel": None, "reason": "dispatch_error"}


def _day_label(value) -> str:
    day = date.fromisoformat(str(value)[:10])
    return f"{day.day} {MONTHS[day.month - 1]} {day.year}"


def _message(conn, tenant, row, courier, status, patient_name, language) -> tuple:
    custom = repo.custom_template(conn, tenant, language)
    title, body = (custom["subject"], custom["body"]) if custom else TEMPLATES[language]
    profile = None
    for branch in ([row["branchId"]] if row["branchId"] else []) + [None]:
        profile = repo.gst_profile(conn, tenant, branch)
        if profile:
            break
    profile = profile or {}
    clinic = profile.get("tradeName")
    if clinic is None:
        clinic = profile.get("legalName")
    values = {
        "patientName": patient_name or "there",
        "clinicName": "our pharmacy" if clinic is None else clinic, "deliveryCode": row["code"],
        "courierName": courier["name"] if courier else row["courier"],
        "awbNumber": row["awbNumber"],
        "trackingUrl": tracking_url(courier["trackingUrlTemplate"], row["awbNumber"])
        if courier else None,
        "shipmentStatus": LABELS[status][language == "hi"],
        "expectedBy": _day_label(row["expectedBy"]) if row["expectedBy"] else None}

    def render(source):
        return re.sub(r"\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}",
                      lambda m: str(values.get(m[1]) or "—"), str(source or ""))

    return render(title), render(body)


# ------------------------------------------------------------------ request orchestration

def courier_query(request, user) -> dict:
    with request.app.state.engine.connect() as conn:
        return scoped_query(conn, request, user, False)


def shipment_query(request, user) -> dict:
    with request.app.state.engine.connect() as conn:
        return scoped_query(conn, request, user, True)


def _announce(request, user, result: tuple, status: str) -> dict:
    row, courier = result
    notification = notify_patient(request.app.state.engine, user, row, courier, status)
    return {"shipment": shipment_dto(row, courier, today()),
            "notification": notification}


def ship_and_announce(request, user, row_id: str, body: dict) -> dict:
    result = write(request, lambda c: ship(c, request, user, row_id, body))
    return _announce(request, user, result, "booked")


def move_and_announce(request, user, row_id: str, body: dict) -> dict:
    result = write(request, lambda c: move(c, request, user, row_id, body))
    return _announce(request, user, result, body["status"])


def couriers_for(request, user, query: dict) -> list:
    return read(request, lambda c: list_couriers(c, user.tenant_id, query))


def create_courier_tx(request, user, body: dict) -> dict:
    return write(request, lambda c: create_courier(c, request, user, body))


def update_courier_tx(request, user, row_id: str, body: dict) -> dict:
    return write(request, lambda c: update_courier(c, request, user, row_id, body))


def delete_courier_tx(request, user, row_id: str) -> dict:
    return write(request, lambda c: delete_courier(c, request, user, row_id))


def shipments_for(request, user, query: dict) -> dict:
    return read(request, lambda c: list_shipments(c, user.tenant_id, query))


def tracking_link_for(request, user, row_id: str) -> dict:
    return read(request, lambda c: tracking_link(c, user, row_id))
