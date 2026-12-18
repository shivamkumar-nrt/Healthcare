"""TenantPharmacyService: the counter's held bills, quote, settings and refill declines."""

import logging
from datetime import datetime, timezone

from fastapi import Request
from sqlalchemy.engine import Connection

from app.core import pharmacy_gst as gst
from app.core import pharmacy_pos_price as price
from app.core import pharmacy_pos_view as view
from app.common.guards.auth import User
from app.core.branches import assert_branch_allowed
from app.common.filters.errors import bad_request, not_found
from app.core.pharmacy_common import assert_record_branch, entity, journal, next_code
from app.core.pharmacy_stock import pos_settings, supply_mode
from app.core.pharmacy_values import num, round2
from app.common.interceptors.response import iso_utc
from app.modules.pharmacy_pos_desk.repository import pharmacy_pos_desk_repository as repo
from app.modules.pharmacy_pos_desk.entity.pharmacy_pos_desk_entity import ALERT_BOUNDS, DEFAULT_ALERTS, LINE_MONEY

logger = logging.getLogger(__name__)


def _items_of(conn: Connection, bill_ids: list) -> list:
    return repo.items_of(conn, bill_ids)


def _present(conn: Connection, tenant: str, bills: list, items: list) -> list:
    """presentHeldBills: priced at the rates stored when parked, through the GST engine."""
    medicines = view.medicine_map(conn, tenant, [i["medicineId"] for i in items])
    patients = view.patient_map(conn, [b["patientId"] for b in bills])
    out = []
    for bill in bills:
        lines = [i for i in items if i["heldBillId"] == bill["id"]]
        priced = {}
        for item in lines:
            key = str(item["medicineId"])
            priced[key] = {**(medicines.get(key) or {}), "sellingPrice": num(item["unitPrice"]),
                           "gstPercent": num(item["gstPercent"])}
        context = price.tax_context(conn, tenant, priced, bill["branchId"])
        totals = price.totals(priced, [{"medicineId": str(i["medicineId"]), "qty": num(i["qty"])}
                                       for i in lines], num(bill["discountPercent"]), context)
        total = totals["totalAmount"]
        tendered = total if bill["paidAmount"] is None else num(bill["paidAmount"])
        paid = round2(max(0, min(tendered, total)))
        due = round2(max(0, total - paid))
        patient = patients.get(str(bill["patientId"]))
        shown = entity(bill)
        out.append({
            **{k: shown[k] for k in ("id", "notes", "code", "branchId", "pharmacyId",
                                     "customerType", "patientId", "customerName",
                                     "customerMobile", "paymentMethod", "consultationId",
                                     "prescriptionId", "createdAt")},
            "patientNumber": (patient or {}).get("patientNumber"),
            "discountPercent": num(bill["discountPercent"]),
            "subtotal": totals["subtotal"], "gstAmount": totals["gstAmount"],
            "discountAmount": totals["discountAmount"], "totalAmount": total,
            "itemCount": totals["itemCount"], "paidAmount": paid, "dueAmount": due,
            "paymentStatus": "Paid" if due <= 0 else "Partial" if paid > 0 else "Pending",
            "items": [view.item_response(i, medicines.get(str(i["medicineId"]))) for i in lines],
        })
    return out


def list_held(conn: Connection, user: User, query: dict) -> list:
    bills = repo.list_held(conn, user.tenant_id, query)
    return _present(conn, user.tenant_id, bills, _items_of(conn, [b["id"] for b in bills]))


def payment_amounts(total: float, paid) -> tuple:
    """resolvePosPaymentAmounts: (paid, due, status)."""
    total = float(f"{total:.2f}")
    paid = total if paid is None else float(f"{float(paid):.2f}")
    if paid < 0:
        raise bad_request("Paid amount cannot be negative.")
    if paid > total:
        raise bad_request("Paid amount cannot exceed total amount.")
    due = float(f"{max(0, total - paid):.2f}")
    return paid, due, "Paid" if due <= 0 else "Partial" if paid > 0 else "Pending"


def customer_name(body: dict, patient_id=None) -> str:
    typed = (body.get("customerName") or "").strip()
    if typed:
        return typed
    if body["customerType"] == "walkin":
        return "Walk-in"
    patient_id = patient_id or body.get("patientId")
    return f"Patient {patient_id}" if patient_id else "Patient"


def _relations(conn: Connection, tenant: str, bill: dict, items: list) -> dict:
    """The held bill as TypeORM loads it with its items, their medicines and the patient."""
    medicines = view.medicine_map(conn, tenant, [i["medicineId"] for i in items])
    patient = view.patient_map(conn, [bill["patientId"]]).get(str(bill["patientId"]))
    return {**entity(bill), "patient": entity(patient),
            "items": [{**entity(i), "medicine": entity(medicines.get(str(i["medicineId"])))}
                      for i in items]}


def create_held(conn: Connection, request: Request, user: User, body: dict) -> dict:
    tenant = user.tenant_id
    view.assert_pos_context(conn, request, user, body)
    lines = body["items"]
    medicines = price.medicines(conn, tenant, lines) if lines else {}
    walkin = body["customerType"] == "walkin"
    context = price.tax_context(conn, tenant, medicines, body.get("branchId"),
                                body.get("buyerGstin"))
    totals = price.totals(medicines, lines, body.get("discountPercent") or 0, context, 0,
                          price.batch_prices(conn, tenant, lines))
    paid = payment_amounts(totals["totalAmount"], body["paidAmount"])[0] \
        if "paidAmount" in body else None
    bill = repo.insert_held_bill(conn, {
        "tenantId": tenant, "code": next_code(conn, tenant, "PHB"),
        "branchId": body.get("branchId"), "pharmacyId": body.get("pharmacyId"),
        "customerType": body["customerType"], "patientId": body.get("patientId"),
        "customerName": customer_name(body),
        "customerMobile": ((body.get("customerMobile") or "").strip() or None) if walkin else None,
        "paymentMethod": body["paymentMethod"],
        "discountPercent": body.get("discountPercent") or 0, "paidAmount": paid,
        "consultationId": body.get("consultationId"),
        "prescriptionId": body.get("prescriptionId"),
        "notes": (body.get("notes") or "").strip() or None, "status": "Held",
        "createdBy": user.id})
    items = []
    for line in lines:
        medicine = medicines[str(line["medicineId"]).lower()]
        items.append(repo.insert_held_item(conn, {
            "heldBillId": bill["id"], "medicineId": medicine["id"],
            "medicineCode": medicine["code"], "medicineName": medicine["name"],
            "qty": line["qty"], "unitPrice": medicine["sellingPrice"],
            "gstPercent": medicine["gstPercent"]}))
    journal(conn, request, user, "CREATE", "pharmacy_pos_held_bill", bill["id"], None,
            _relations(conn, tenant, bill, items))
    return _present(conn, tenant, [bill], items)[0]


def _held(conn: Connection, user: User, bill_id: str) -> dict:
    bill = repo.find_held_bill(conn, user.tenant_id, bill_id)
    if not bill or bill["status"] != "Held":
        raise not_found("Held bill not found.")
    assert_record_branch(conn, user, bill["branchId"])
    return bill


def resume(conn: Connection, request: Request, user: User, bill_id: str) -> dict:
    bill = _held(conn, user, bill_id)
    repo.update_held_bill(conn, bill, {"status": "Resumed"})
    journal(conn, request, user, "UPDATE", "pharmacy_pos_held_bill", bill["id"],
            {"status": "Held"}, {"status": "Resumed"})
    return _present(conn, user.tenant_id, [bill], _items_of(conn, [bill["id"]]))[0]


def discard(conn: Connection, request: Request, user: User, bill_id: str) -> dict:
    bill = _held(conn, user, bill_id)
    repo.update_held_bill(conn, bill, {"status": "Discarded"})
    journal(conn, request, user, "DELETE", "pharmacy_pos_held_bill", bill["id"],
            {"status": "Held"}, {"status": "Discarded"})
    return {"id": str(bill["id"]), "status": "Discarded"}


# ------------------------------------------------------------------ quote


def quote(conn: Connection, user: User, body: dict) -> dict:
    tenant, items, branch = user.tenant_id, body["items"], body.get("branchId")
    price.assert_internal_branch(conn, tenant, branch, None)
    medicines = price.medicines(conn, tenant, items)
    context = price.tax_context(conn, tenant, medicines, branch, body.get("buyerGstin"))
    problem = gst.identity_problem(context["profile"])
    if problem:
        raise bad_request(problem)
    totals = price.totals(medicines, items, body.get("discountPercent") or 0, context,
                          body.get("deliveryCharge") or 0,
                          price.batch_prices(conn, tenant, items))
    bill = totals["gst"]
    lines = {x["lineId"]: x for x in bill["lines"]}
    profile = context["profile"] or {}
    return {
        "lines": [{"index": i, "medicineId": item["medicineId"], "qty": item["qty"],
                   **{k: lines.get(i, {}).get(k, 0) for k in LINE_MONEY}}
                  for i, item in enumerate(items)],
        **{k: bill[k] for k in ("grossAmount", "discountAmount", "taxableValue", "cgst", "sgst",
                                "igst", "cessAmount", "taxAmount", "subTotal", "roundOff",
                                "isInterState")},
        "deliveryCharge": totals["deliveryCharge"],
        "deliveryGstPercent": totals["deliveryTax"]["percent"],
        "deliveryGstAmount": totals["deliveryTax"]["amount"],
        "totalAmount": totals["totalAmount"], "itemCount": totals["itemCount"],
        "priceIncludesGst": profile.get("priceIncludesGst", False),
        "roundToRupee": profile.get("roundToRupee", True),
        "invoiceDate": context["invoiceDate"],
    }


# ------------------------------------------------------------------ settings and branches

def alert_settings(raw) -> dict:
    """resolveAlertSettings: stored values over the defaults, numbers clamped."""
    source = raw if isinstance(raw, dict) else {}
    out = {}
    for key, defaults in DEFAULT_ALERTS.items():
        stored = source.get(key) if isinstance(source.get(key), dict) else {}
        section = {}
        for field, fallback in defaults.items():
            value = stored.get(field)
            if isinstance(fallback, bool):
                section[field] = value if isinstance(value, bool) else fallback
                continue
            low, high, integer = ALERT_BOUNDS[field]
            try:
                if isinstance(value, bool) or (isinstance(value, str) and not value.strip()):
                    raise ValueError
                parsed = float(value)
                parsed = int(parsed) if integer else round2(parsed)
                section[field] = num(min(high, max(low, parsed)))
            except (TypeError, ValueError, OverflowError):
                section[field] = fallback
        out[key] = section
    return out


def settings(conn: Connection, user: User) -> dict:
    row = pos_settings(conn, user.tenant_id)
    return {**view.pos_settings_response(row, supply_mode(row)),
            "alertSettings": alert_settings(row["alertSettings"])}


def branch_access(conn: Connection, user: User) -> dict:
    tenant = user.tenant_id
    closed = [(i, mode, op) for i, (mode, op) in price.branch_modes(conn, tenant).items()
              if mode != "internal"]
    names = {str(r["id"]): r["name"] for r in repo.tenant_names(
        conn, [op for _, _, op in closed if op])}
    source = view.prescription_source(conn, tenant)
    locations = None
    if source["hostBranchIds"] is not None:
        locations = [r["name"] for r in repo.branch_names(
            conn, source["hostBranchIds"], source["tenantId"])]
    return {"closedBranches": [{"branchId": i, "mode": "off" if mode == "off" else "external",
                                "operatorName": names.get(op) if op else None}
                               for i, mode, op in closed],
            "operatorLocations": locations}


# ------------------------------------------------------------------ refill requests

def decline(conn: Connection, user: User, request_id: str, reason) -> dict:
    source = view.prescription_source(conn, user.tenant_id)
    if source["hostBranchIds"] is not None:
        raise not_found("Refill request not found.")
    tenant = source["tenantId"]
    row = repo.find_reorder_request(conn, tenant, request_id)
    if not row:
        raise not_found("Refill request not found.")
    if row["status"] != "Pending":
        raise bad_request(f"This refill request is already {row['status'].lower()}.")
    if row["appointmentId"]:
        appointment = repo.appointment_branch(conn, row["appointmentId"], tenant)
        if appointment and appointment["branchId"]:
            assert_branch_allowed(conn, user, str(appointment["branchId"]))
    handled = datetime.now(timezone.utc)
    local = handled.astimezone().replace(tzinfo=None)
    repo.update_reorder_request(
        conn, row, {"status": "Cancelled", "handledAt": local, "handledByUserId": user.id})
    reason = (reason or "").strip()
    try:
        with conn.begin_nested():
            repo.insert_communication(conn, {
                "tenantId": tenant, "patientId": row["patientId"], "channel": "IN_APP",
                "direction": "OUTBOUND", "purpose": "CLINICAL",
                "title": "Medicine reorder request declined",
                "body": f"The pharmacy could not refill this prescription: {reason}" if reason
                else "The pharmacy could not refill this prescription.",
                "templateKey": "pharmacy.prescription.reorder.declined",
                "staffUserId": user.id, "occurredAt": local})
    except Exception:  # the decline stands; only the register row is lost
        logger.warning("Could not log the declined refill %s", row["id"])
    return {"id": str(row["id"]), "status": "Cancelled",
            "handledAt": iso_utc(handled.replace(tzinfo=None))}
