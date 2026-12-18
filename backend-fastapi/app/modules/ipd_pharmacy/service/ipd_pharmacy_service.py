"""The pharmacist's side of in-patient medicines. Port of ipd-pharmacy.service.ts.

Stock moves through the pharmacy's own ledger (app.core.pharmacy_stock), and the charge is posted
in the same transaction so stock and bill cannot disagree.
"""

import uuid

from fastapi import Request

from app.core import ipd_second as db
from app.core import pharmacy_stock as stock
from app.common.guards.auth import User
from app.common.filters.errors import bad_request, not_found
from app.common.interceptors.response import iso_utc
from app.modules.appointments.repository import appointments_repository as records
from app.modules.ipd_billing.service import ipd_billing_ledger_service as ledger
from app.modules.ipd_billing.service.ipd_billing_money_service import round2
from app.modules.ipd_pharmacy.repository import ipd_pharmacy_repository as repo
from app.modules.ipd_pharmacy.entity.ipd_pharmacy_entity import CONTROLLED_SCHEDULES, ISSUE_SOURCE



def _engine(request: Request):
    return request.app.state.engine


def is_controlled(medicine: dict) -> bool:
    """Narcotics and scheduled drugs need the H1 register, which only the counter keeps."""
    return bool(medicine.get("isNarcotic")) or \
        (medicine.get("schedule") or "").upper() in CONTROLLED_SCHEDULES


def locations(request: Request, user: User) -> list[dict]:
    with _engine(request).connect() as conn:
        params = {"t": user.tenant_id}
        scope = db.scope_where(conn, request, user, '"branchId"', params)
        found = repo.locations(conn, user.tenant_id, scope, params)
    return [{"id": str(r["id"]), "name": r["name"], "code": r["code"]} for r in found]


def queue(request: Request, user: User) -> list[dict]:
    """Active medicine orders for admitted patients, with what has been issued so far."""
    tenant = user.tenant_id
    with _engine(request).connect() as conn:
        params = {"t": tenant}
        scope = db.scope_where(conn, request, user, 'o."branchId"', params)
        orders = repo.queue_orders(conn, scope, params)
        if not orders:
            return []
        ids = [str(o["id"]) for o in orders]
        meds = {str(m["orderId"]): m for m in repo.order_medications(conn, tenant, ids)}
        admissions = {str(a["id"]): a for a in repo.queue_admissions(
            conn, tenant, list({str(o["admissionId"]) for o in orders}))}
        issued = {str(r["orderId"]): r for r in repo.issued_totals(conn, tenant, ids)}
        given = {str(r["orderId"]): r["n"] for r in repo.doses_given(conn, tenant, ids)}
    out = []
    for order in orders:
        key = str(order["id"])
        med, adm = meds.get(key), admissions.get(str(order["admissionId"]))
        if not med or not adm:
            continue
        stats = issued.get(key) or {}
        out.append({
            "orderId": key, "admissionId": str(order["admissionId"]),
            "patientName": adm["fullName"], "patientUhid": adm["patientNumber"],
            "ward": adm["ward"] or "", "bedNumber": adm["bedNumber"],
            "medicineId": str(med["medicineId"]), "medicineName": med["medicineName"],
            "doseText": f"{db.num(med['doseAmount'])} {med['doseUnit']} {med['route']}",
            "frequency": med["frequency"], "durationDays": med["durationDays"],
            "isPrn": med["isPrn"], "isHighAlert": med["isHighAlert"],
            "isControlled": is_controlled(med), "orderedAt": iso_utc(order["orderedAt"]),
            "issuedQty": db.num(stats.get("qty")), "lastIssuedAt": iso_utc(stats.get("last")),
            "dosesGiven": given.get(key, 0)})
    return out


def _to_dto(issue: dict, charge: dict | None, names: dict) -> dict:
    amount = db.num(charge["amount"] if charge else 0)
    tax = db.num(charge["taxAmount"] if charge else 0)
    return {
        "id": str(issue["id"]), "issueNumber": issue["issueNumber"],
        "orderId": str(issue["orderId"]), "medicineName": issue["medicineName"],
        "qty": issue["qty"], "amount": amount, "taxAmount": tax,
        "total": db.num(round2(amount + tax)),
        "batches": [{"batchNo": b["batchNo"], "expiryDate": b["expiryDate"], "qty": b["qty"],
                     "unitPrice": b["unitPrice"]} for b in issue["batchBreakdown"]],
        "issuedByName": names.get(str(issue["issuedByUserId"]), "Staff"),
        "issuedAt": iso_utc(issue["issuedAt"]), "status": issue["status"],
        "voidReason": issue["voidReason"], "note": issue["note"]}


def list_for_admission(request: Request, user: User, admission_id: str) -> list[dict]:
    tenant = user.tenant_id
    with _engine(request).connect() as conn:
        db.admission(conn, request, user, admission_id)
        issues = repo.issues_for_admission(conn, tenant, admission_id)
        charges = {str(c["id"]): c for c in repo.charge_amounts(
            conn, tenant, [str(i["chargeId"]) for i in issues])}
        names = db.staff_names(conn, [i[k] for i in issues
                                      for k in ("issuedByUserId", "voidedByUserId")])
    return [_to_dto(i, charges.get(str(i["chargeId"])), names) for i in issues]


def _visible(conn, request: Request, user: User, admission_id, message: str) -> None:
    """The admission is in the caller's branch scope, else the child record is "not found"."""
    params = {"id": admission_id, "t": user.tenant_id}
    scope = db.scope_where(conn, request, user, '"branchId"', params)
    if not repo.admission_visible(conn, admission_id, user.tenant_id, scope, params):
        raise not_found(message)


def _one(conn, table: str, tenant: str, row_id) -> dict | None:
    return repo.find_by_id(conn, table, tenant, row_id)


def _candidates(conn, tenant: str, medicine_id, location: dict) -> list[dict]:
    """loadBatchCandidates at one pharmacy, in dispensing order."""
    batches = repo.medicine_batches(conn, tenant, medicine_id)
    ids = [str(b["id"]) for b in batches]
    if not ids:
        return []
    held = stock.batch_balances(conn, tenant, ids, location)
    reserved = {str(r["batchId"]): r["qty"] for r in repo.reserved_quantities(conn, tenant, ids)}
    for batch in batches:
        key = str(batch["id"])
        batch["available"] = max(0, int(held.get(key, 0)) - int(reserved.get(key, 0)))
    batches.sort(key=lambda b: (str(b["expiryDate"]),
                                b["receivedAt"].timestamp() if b["receivedAt"] else 0,
                                db.locale_key(b["batchNo"])))
    return batches


def _allocate(conn, tenant: str, medicine: dict, qty: int, location: dict) -> list[dict]:
    name = medicine["name"]
    batches = _candidates(conn, tenant, medicine["id"], location)
    if not batches:
        raise bad_request(f"{name} has no batches on record. Receive stock before dispensing.")
    taken, skipped, remaining = [], [], qty
    for batch in batches:
        reason = {"Quarantined": "quarantined", "WrittenOff": "written-off"}.get(batch["status"])
        if not reason and stock.batch_expired(batch["expiryDate"]):
            reason = "expired"
        if reason:
            skipped.append(f"{batch['batchNo']} ({reason})")
            continue
        take = min(remaining, batch["available"])
        if take > 0:
            taken.append({"batchId": str(batch["id"]), "batchNo": batch["batchNo"],
                          "expiryDate": str(batch["expiryDate"]), "qty": take,
                          "unitPrice": db.num(batch["sellingPrice"])})
            remaining -= take
    if remaining > 0:
        message = (f"Insufficient stock for medicine {name} "
                   f"({qty - remaining} available, {qty} requested).")
        if skipped:
            message += f" Unavailable batches: {', '.join(skipped)}."
        raise bad_request(message)
    return taken


def issue(request: Request, user: User, order_id: str, dto: dict) -> dict:
    tenant, qty = user.tenant_id, int(dto["qty"])
    with _engine(request).connect() as conn:
        order = _one(conn, "ipd_orders", tenant, order_id)
        if not order or order["orderType"] != "Medication":
            raise not_found("Medicine order not found")
        _visible(conn, request, user, order["admissionId"], "Medicine order not found")

    now, issue_id = db.utc_now(), str(uuid.uuid4())
    with stock.write_tx(_engine(request)) as conn:
        ledger.lock_admission(conn, order["admissionId"])
        admission = _one(conn, "ipd_admissions", tenant, order["admissionId"])
        if admission["status"] != "Active":
            raise db.conflict("The patient is no longer admitted")
        current = _one(conn, "ipd_orders", tenant, order_id)
        if current["status"] != "Active":
            raise db.conflict(f"This order is {current['status']} and cannot be issued against")
        if repo.final_bills_issued(conn, admission["id"]):
            raise db.conflict(
                "The final bill has been issued. Cancel it to issue more medicine.")
        med = repo.order_medication(conn, order_id)
        medicine = _one(conn, "pharmacy_medicines", tenant, med["medicineId"])
        if not medicine:
            raise not_found("Medicine not found")
        if is_controlled(medicine):
            raise db.unprocessable(
                "This is a controlled medicine. It must be dispensed at the pharmacy counter so "
                "the H1 register is kept. Add it to the bill as a manual charge.")

        number = ledger.next_number(conn, tenant, "ISS")
        location = stock.stock_scope(conn, tenant, pharmacy_id=dto["pharmacyId"])
        lines = _allocate(conn, tenant, medicine, qty, location)
        for line in lines:
            stock.apply_batch_delta(conn, user, medicine, line["batchId"], line["qty"], {
                "type": "Stock Out", "referenceType": "Manual", "referenceId": issue_id,
                "referenceCode": number, "reason": "Issued to in-patient",
                "notes": f"Admission {admission['admissionNumber']}",
                "unitPrice": line["unitPrice"], "location": location})

        amount = round2(sum(x["qty"] * x["unitPrice"] for x in lines))
        if amount <= 0:
            raise db.unprocessable(
                f"{med['medicineName']} has no selling price on the batch, so it cannot be "
                "charged. Set the price in Pharmacy first.")
        gst = db.num(medicine["gstPercent"])
        tax = round2(amount * gst / 100)
        breakdown = ", ".join(f"{x['batchNo']}×{x['qty']}" for x in lines)
        zone = records.time_zone(conn, tenant)
        charge_id = ledger.add_charge_row(conn, {
            "tenantId": tenant, "branchId": str(admission["branchId"]),
            "admissionId": str(admission["id"]), "patientId": str(admission["patientId"]),
            "chargeType": "Pharmacy", "sourceType": ISSUE_SOURCE, "sourceKey": issue_id,
            "description": f"{med['medicineName']} × {qty} ({breakdown})"[:255],
            "qty": qty, "rate": round2(amount / qty), "gstPercent": gst, "amount": amount,
            "taxAmount": tax, "serviceDate": db.clinic_day(db.utc_now(), zone),
            "postedByUserId": user.id, "postedAt": now, "createdAt": now,
            "note": f"Issue {number}"})
        repo.insert_issue(conn, {
            "id": issue_id, "tenantId": tenant, "branchId": str(admission["branchId"]),
            "admissionId": str(admission["id"]), "patientId": str(admission["patientId"]),
            "orderId": order_id, "medicineId": str(med["medicineId"]),
            "medicineName": med["medicineName"], "issueNumber": number,
            "pharmacyId": dto["pharmacyId"], "qty": qty, "gstPercent": gst,
            "batchBreakdown": lines, "chargeId": charge_id, "issuedByUserId": user.id,
            "issuedAt": now, "status": "Issued", "createdAt": now,
            "note": (dto.get("note") or "").strip() or None})
        db.audit(conn, request, user, "CREATE", "ipd_ward_issue", issue_id, {
            "admissionId": str(admission["id"]), "orderId": order_id,
            "medicineId": str(med["medicineId"]), "qty": qty, "issueNumber": number,
            "chargeTotal": db.num(round2(amount + tax))})
        row = _one(conn, "ipd_ward_issues", tenant, issue_id)
        charge = _one(conn, "ipd_charges", tenant, charge_id)
        names = db.staff_names(conn, [user.id])
    return _to_dto(row, charge, names)


def void_issue(request: Request, user: User, issue_id: str, reason: str) -> dict:
    tenant = user.tenant_id
    with _engine(request).connect() as conn:
        found = _one(conn, "ipd_ward_issues", tenant, issue_id)
        if not found:
            raise not_found("Issue not found")
        _visible(conn, request, user, found["admissionId"], "Issue not found")

    now = db.utc_now()
    with stock.write_tx(_engine(request)) as conn:
        ledger.lock_admission(conn, found["admissionId"])
        issued = _one(conn, "ipd_ward_issues", tenant, issue_id)
        if issued["status"] != "Issued":
            raise db.conflict("This issue is already voided")
        charge = _one(conn, "ipd_charges", tenant, issued["chargeId"])
        if charge["status"] == "Billed":
            raise db.conflict("This issue is on an issued bill. Cancel the bill first.")

        medicine = _one(conn, "pharmacy_medicines", tenant, issued["medicineId"])
        if not medicine:
            raise bad_request("Medicine not found.")
        location = stock.stock_scope(conn, tenant, pharmacy_id=str(issued["pharmacyId"]))
        for line in issued["batchBreakdown"]:
            stock.apply_batch_delta(conn, user, medicine, line["batchId"], -line["qty"], {
                "type": "Returned", "referenceType": "Manual", "referenceId": issue_id,
                "referenceCode": issued["issueNumber"],
                "reason": "Returned from in-patient issue", "notes": reason.strip(),
                "location": location})
        ledger.reverse_row(conn, charge, f"Issue {issued['issueNumber']} voided", now, user.id)
        repo.void_issue(conn, issue_id, user.id, now, reason.strip())
        db.audit(conn, request, user, "STATUS_CHANGE", "ipd_ward_issue", issue_id,
                 {"status": "Voided", "issueNumber": issued["issueNumber"], "qty": issued["qty"]},
                 {"status": "Issued"})
    listed = list_for_admission(request, user, str(found["admissionId"]))
    return next(i for i in listed if i["id"] == issue_id.lower())
