"""The running bill, deposits, bills, payments and tariffs. Port of ipd-billing.service.ts."""

import logging
from datetime import datetime

from fastapi import Request

from app.core import ipd_second as db
from app.core import staff_notice
from app.common.guards.auth import User
from app.common.filters.errors import not_found
from app.common.interceptors.response import iso_utc
from app.modules.appointments.repository import appointments_repository as records
from app.modules.ipd_billing.repository import ipd_billing_repository as repo
from app.modules.ipd_billing.service import ipd_billing_ledger_service as ledger
from app.modules.ipd_billing.service import ipd_billing_money_service as money
from app.modules.procedure_catalog.service.procedure_catalog_service import round2

logger = logging.getLogger("klinivate")
num = db.num


def _engine(request: Request):
    return request.app.state.engine


def _text(value: str | None) -> str | None:
    return (value or "").strip() or None


def _id(value) -> str | None:
    return str(value) if value else None


def _day(value) -> str | None:
    return str(value) if value else None


def _total(values) -> float:
    return round2(sum(values))


def charge_line(row: dict, reversed_ids: set, bill_numbers: dict, names: dict) -> dict:
    by = _id(row["postedByUserId"])
    return {
        "id": str(row["id"]), "chargeType": row["chargeType"], "description": row["description"],
        "qty": num(row["qty"]), "rate": num(row["rate"]), "gstPercent": num(row["gstPercent"]),
        "amount": num(row["amount"]), "taxAmount": num(row["taxAmount"]),
        "total": num(round2(float(row["amount"]) + float(row["taxAmount"]))),
        "serviceDate": _day(row["serviceDate"]), "status": row["status"],
        "billNumber": bill_numbers.get(str(row["billId"])) if row["billId"] else None,
        "isReversal": bool(row["reversalOf"]), "isReversed": str(row["id"]) in reversed_ids,
        "isManual": row["sourceType"] is None and not row["reversalOf"],
        "postedByName": names.get(by, "Staff") if by else "System",
        "postedAt": iso_utc(row["postedAt"]), "note": row["note"],
    }


def bill_summary(bill: dict, payments: list[dict], names: dict) -> dict:
    own = [p for p in payments if p["billId"] == bill["id"]]
    paid = _total(float(p["amount"]) for p in own)
    net = float(bill["netAmount"])
    cancelled = bill["status"] == "Cancelled"
    dues = money.payer_dues(float(bill["patientShare"]), float(bill["corporateShare"]), cancelled,
                            [(p["payer"], float(p["amount"])) for p in own])
    approver = _id(bill["discountApprovedByUserId"])
    return {
        "id": str(bill["id"]), "billNumber": bill["billNumber"], "billType": bill["billType"],
        "periodFrom": _day(bill["periodFrom"]), "periodTo": _day(bill["periodTo"]),
        "subtotal": num(bill["subtotal"]), "taxTotal": num(bill["taxTotal"]),
        "discountAmount": num(bill["discountAmount"]), "discountReason": bill["discountReason"],
        "discountApprovedByName": names.get(approver) if approver else None,
        "netAmount": num(net), "paid": num(paid),
        "due": 0 if cancelled else num(round2(net - paid)),
        "paymentStatus": money.payment_status(net, paid), "status": bill["status"],
        "issuedByName": names.get(str(bill["issuedByUserId"]), "Staff"),
        "issuedAt": iso_utc(bill["issuedAt"]), "cancelReason": bill["cancelReason"],
        "payerType": bill["payerType"], "billToName": bill["billToName"],
        "billToGstin": bill["billToGstin"], "billToAddress": bill["billToAddress"],
        "employeeId": bill["employeeId"], "authorisationRef": bill["authorisationRef"],
        "corporateShare": num(bill["corporateShare"]), "patientShare": num(bill["patientShare"]),
        **dues, "corporateDueDate": _day(bill["corporateDueDate"]),
    }


def deposit_line(row: dict, names: dict) -> dict:
    by = _id(row["receivedByUserId"])
    return {
        "id": str(row["id"]), "kind": row["kind"], "amount": num(row["amount"]),
        "method": row["method"], "reference": row["reference"],
        "receiptNumber": row["receiptNumber"],
        "receivedByName": names.get(by, "Staff") if by else "System",
        "receivedAt": iso_utc(row["receivedAt"]), "note": row["note"],
    }


def payment_line(row: dict, names: dict) -> dict:
    return {
        "id": str(row["id"]), "billId": str(row["billId"]), "amount": num(row["amount"]),
        "method": row["method"], "reference": row["reference"],
        "receiptNumber": row["receiptNumber"],
        "receivedByName": names.get(str(row["receivedByUserId"]), "Staff"),
        "receivedAt": iso_utc(row["receivedAt"]), "payer": row["payer"],
    }


def _reversed(rows: list[dict]) -> set:
    return {str(r["reversalOf"]) for r in rows if r["reversalOf"]}


def _of(conn, table: str, tenant: str, column: str, value: str, order: str = "") -> list[dict]:
    """Table, column and order come from this module, never from the request."""
    return repo.owned_rows(conn, table, tenant, column, value, order)


def summary(request: Request, user: User, admission_id: str) -> dict:
    engine, tenant = _engine(request), user.tenant_id
    with engine.connect() as conn:
        admission = db.admission(conn, request, user, admission_id)
    ledger.sync_admission(engine, admission["id"], tenant)
    with engine.connect() as conn:
        aid = admission["id"]
        rows = _of(conn, "ipd_charges", tenant, "admissionId", aid,
                   ' ORDER BY "serviceDate", "postedAt" LIMIT 5000')
        deposits = _of(conn, "ipd_deposits", tenant, "admissionId", aid,
                       ' ORDER BY "receivedAt" DESC')
        bills = _of(conn, "ipd_bills", tenant, "admissionId", aid, ' ORDER BY "issuedAt" DESC')
        payments = _of(conn, "ipd_payments", tenant, "admissionId", aid)
        tariffs = repo.active_tariffs(conn, tenant)
        visit_doctors = repo.visit_doctors(conn, tenant, aid)
        names = db.staff_names(conn, [
            *(r["postedByUserId"] for r in rows), *(d["receivedByUserId"] for d in deposits),
            *(u for b in bills for u in (b["issuedByUserId"], b["discountApprovedByUserId"])),
            *(p["receivedByUserId"] for p in payments)])
        package = ledger.active_package(conn, tenant, aid)
        zone = records.time_zone(conn, tenant)
        sponsor = repo.active_sponsor_name(conn, tenant, aid)
    numbers = {str(b["id"]): b["billNumber"] for b in bills}
    lines = [charge_line(r, _reversed(rows), numbers, names) for r in rows]
    by_type: dict = {}
    for line in lines:
        entry = by_type.setdefault(line["chargeType"], [0.0, 0])
        entry[0] = round2(entry[0] + line["total"])
        entry[1] += 1
    charges_total = _total(c["total"] for c in lines)
    held = money.deposit_balance(
        [(d["kind"], float(d["amount"])) for d in deposits],
        sum(float(p["amount"]) for p in payments if p["method"] == "Deposit"))
    discounts = _total(float(b["discountAmount"]) for b in bills if b["status"] == "Issued")
    paid = _total(float(p["amount"]) for p in payments)
    summaries = [bill_summary(b, payments, names) for b in bills]

    warnings = []
    has_default = any(t["chargeType"] == "DoctorVisit" and not t["doctorId"] for t in tariffs)
    rated = {t["doctorId"] for t in tariffs}
    if any(not has_default and v["doctorId"] not in rated for v in visit_doctors):
        warnings.append("A doctor has visited this patient but no doctor-visit rate is set, so"
                        " those visits are not being charged. Ask the Director to set the tariff.")
    if package:
        deviation = money.package_deviation(
            rows, package["includedChargeTypes"],
            money.package_last_day(ledger.admission_day(admission, zone), package["includedDays"]),
            float(package["price"]), float(package["gstPercent"]))
        warnings += money.deviation_warnings(package["name"], deviation, package["includedDays"])
    corporate_due = _total(b["corporateDue"] for b in summaries)
    return {
        "charges": lines,
        "byType": [{"chargeType": k, "total": num(v[0]), "lines": v[1]}
                   for k, v in by_type.items()],
        "chargesTotal": num(charges_total),
        "unbilledTotal": num(_total(c["total"] for c in lines if c["status"] == "Posted")),
        "deposits": [deposit_line(d, names) for d in deposits],
        "depositBalance": num(held),
        "bills": summaries,
        "billsDue": num(_total(b["due"] for b in summaries)),
        "balance": num(round2(charges_total - discounts - paid - held - corporate_due)),
        "corporateDue": num(corporate_due),
        "sponsorName": sponsor["corporateName"] if sponsor else None,
        "warnings": warnings,
    }


def _charge(conn, charge_id: str) -> dict:
    return repo.get_charge(conn, charge_id)


def _charge_response(request: Request, user: User, row: dict) -> dict:
    with _engine(request).connect() as conn:
        names = db.staff_names(conn, [user.id])
    return charge_line(row, set(), {}, names)


def add_charge(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    engine, tenant = _engine(request), user.tenant_id
    with engine.connect() as conn:
        admission = db.admission(conn, request, user, admission_id)
        zone = records.time_zone(conn, tenant)
    today = records.zoned_now(zone)[0]
    day = dto.get("serviceDate")
    day = today if day is None else day
    if day > today:
        raise db.unprocessable("The service date cannot be in the future")
    if day < db.clinic_day(admission["admittedOn"], zone):
        raise db.unprocessable("The service date is before the admission")
    qty, rate, gst = dto["qty"], dto["rate"], dto.get("gstPercent") or 0
    amount, tax, total = money.line_amounts(qty, rate, gst)
    now = db.utc_now()
    with engine.begin() as conn:
        ledger.lock_admission(conn, admission["id"])
        if ledger.final_bills(conn, admission["id"]):
            raise db.conflict("The final bill has been issued. Cancel it to add more charges.")
        charge_id = ledger.add_charge_row(conn, {
            "tenantId": tenant, "branchId": admission["branchId"],
            "admissionId": admission["id"], "patientId": admission["patientId"],
            "chargeType": dto["chargeType"], "description": dto["description"].strip(),
            "qty": qty, "rate": rate, "gstPercent": gst, "amount": amount, "taxAmount": tax,
            "serviceDate": day, "postedByUserId": user.id, "postedAt": now, "createdAt": now,
            "note": _text(dto.get("note"))})
        db.audit(conn, request, user, "CREATE", "ipd_charge", charge_id,
                 {"admissionId": admission["id"], "chargeType": dto["chargeType"],
                  "total": num(total)})
        saved = _charge(conn, charge_id)
    return _charge_response(request, user, saved)


def reverse_charge(request: Request, user: User, charge_id: str, reason: str) -> dict:
    engine, tenant = _engine(request), user.tenant_id
    with engine.connect() as conn:
        original = repo.find_charge_admission(conn, charge_id, tenant)
        if not original:
            raise not_found("Charge not found")
        admission = db.admission(conn, request, user, str(original["admissionId"]))
    now = db.utc_now()
    with engine.begin() as conn:
        ledger.lock_admission(conn, admission["id"])
        current = _charge(conn, charge_id)
        if current["reversalOf"]:
            raise db.conflict("A reversal cannot be reversed")
        if current["sourceType"] is not None:
            raise db.conflict(
                "This charge is posted by the system (a bed, visit or nursing day, or a package"
                " line) and cannot be reversed by hand. It corrects itself when the chart or the"
                " package is corrected.")
        if current["status"] == "Billed":
            raise db.conflict("This charge is on an issued bill. Cancel the bill first.")
        if repo.count_reversals(conn, charge_id):
            raise db.conflict("This charge has already been reversed")
        created = ledger.reverse_row(conn, current, reason.strip(), now, user.id)
        db.audit(conn, request, user, "CREATE", "ipd_charge", created,
                 {"reversalOf": str(current["id"]), "admissionId": admission["id"]})
        saved = _charge(conn, created)
    return _charge_response(request, user, saved)


def _held(conn, tenant: str, admission_id: str) -> float:
    deposits = _of(conn, "ipd_deposits", tenant, "admissionId", admission_id)
    used = repo.deposit_payments_total(conn, tenant, admission_id)
    return money.deposit_balance([(d["kind"], float(d["amount"])) for d in deposits],
                                 float(used or 0))


def write_deposit(request: Request, user: User, admission_id: str, kind: str,
                  dto: dict) -> dict:
    engine, tenant = _engine(request), user.tenant_id
    with engine.connect() as conn:
        admission = db.admission(conn, request, user, admission_id)
    now = db.utc_now()
    amount = dto["amount"]
    with engine.begin() as conn:
        ledger.lock_admission(conn, admission["id"])
        if kind == "Refund":
            balance = _held(conn, tenant, admission["id"])
            if amount > balance + money.TOLERANCE:
                raise db.unprocessable(f"Only {db.fixed(balance)} is held as deposit, so"
                                       f" {db.fixed(amount)} cannot be refunded")
        receipt = ledger.next_number(conn, tenant, "RCT")
        created = repo.insert_deposit(conn, {
            "tenantId": tenant, "branchId": admission["branchId"],
            "admissionId": admission["id"], "patientId": admission["patientId"], "kind": kind,
            "amount": amount, "method": dto["method"],
            "reference": _text(dto.get("reference")), "receiptNumber": receipt,
            "receivedByUserId": user.id, "receivedAt": now, "createdAt": now,
            "note": _text(dto.get("note"))})
        db.audit(conn, request, user, "CREATE", "ipd_deposit", created,
                 {"admissionId": admission["id"], "kind": kind, "amount": num(amount),
                  "method": dto["method"], "receiptNumber": receipt})
        saved = repo.get_deposit(conn, created)
        names = db.staff_names(conn, [user.id])
    return deposit_line(saved, names)


def _addressee(conn, tenant: str, admission_id: str, net: float) -> dict:
    own = {"payerType": "Patient", "corporateShare": 0, "patientShare": net}
    sponsor = repo.active_sponsor(conn, tenant, admission_id)
    if not sponsor:
        return own
    covered = repo.sponsor_covered(conn, tenant, admission_id, sponsor["id"])
    limit = None if sponsor["coverLimit"] is None else float(sponsor["coverLimit"])
    corporate, patient = money.split_bill(net, limit, float(covered))
    if corporate <= 0:
        return own
    today = records.zoned_now(records.time_zone(conn, tenant))[0]
    return {
        "payerType": "Corporate", "corporateId": str(sponsor["corporateId"]),
        "sponsorshipId": str(sponsor["id"]), "billToName": sponsor["corporateName"],
        "billToGstin": sponsor["corporateGstin"], "billToAddress": sponsor["billingAddress"],
        "employeeId": sponsor["employeeId"], "authorisationRef": sponsor["authorisationRef"],
        "corporateShare": corporate, "patientShare": patient,
        "corporateDueDate": money.add_days(today, sponsor["creditDays"]),
    }


def _rupees(value: float) -> str:
    text_value = db.inr(value)
    if not float(value).is_integer():
        head, _, fraction = text_value.partition(".")
        text_value = f"{head}.{fraction:0<2}"
    return f"₹{text_value}"


def _notify_bill(request: Request, tenant: str, bill: dict) -> None:
    """IpdCommunicationsService.billIssued; a failed message never fails the bill."""
    try:
        with _engine(request).connect() as conn:
            row = repo.bill_notice_row(conn, bill["id"], tenant)
        if not row:
            return
        email = (row["email"] or "").strip() or None
        if not (email or (row["phone"] or "").strip()):
            return
        kind = "final" if bill["billType"] == "Final" else "interim"
        staff_notice.send_for_event(
            _engine(request), tenant, "ipd_bill_ready",
            f"Your {kind} hospital bill from {row['clinic']}",
            f"Your {kind} bill {bill['billNumber']} for admission {row['admissionNumber']} at"
            f" {row['clinic']} is ready: {_rupees(bill['netAmount'])},"
            f" {_rupees(max(0, bill['patientDue']))} due.", email)
    except Exception as error:
        logger.warning("ipd_notification dispatch_failed for bill %s: %s", bill["id"],
                       type(error).__name__)


def issue_bill(request: Request, user: User, admission_id: str, bill_type: str,
               discount: dict | None) -> dict:
    engine, tenant = _engine(request), user.tenant_id
    with engine.connect() as conn:
        admission = db.admission(conn, request, user, admission_id)
    if bill_type == "Final" and admission["status"] == "Active":
        raise db.conflict("The final bill can be issued once the patient has been discharged")
    ledger.sync_admission(engine, admission["id"], tenant)
    now = db.utc_now()
    with engine.begin() as conn:
        ledger.lock_admission(conn, admission["id"])
        if ledger.final_bills(conn, admission["id"]):
            raise db.conflict("The final bill has already been issued")
        open_lines = [r for r in ledger.charges(conn, tenant, admission["id"])
                      if r["status"] == "Posted" and r["billId"] is None]
        if not open_lines and bill_type != "Final":
            raise db.conflict("There is nothing new to bill")
        requested = discount["amount"] if discount else 0
        subtotal = _total(float(r["amount"]) for r in open_lines)
        tax = _total(float(r["taxAmount"]) for r in open_lines)
        gross = round2(subtotal + tax)
        applied = min(max(round2(requested), 0), max(gross, 0))
        net = round2(gross - applied)
        if requested > gross + money.TOLERANCE:
            raise db.unprocessable("The discount is more than the bill")
        zone = records.time_zone(conn, tenant)
        days = sorted(str(r["serviceDate"]) for r in open_lines) or [
            db.clinic_day(admission["admittedOn"], zone),
            db.clinic_day(admission["dischargedOn"] or now, zone)]
        addressee = _addressee(conn, tenant, admission["id"], net)
        number = ledger.next_number(conn, tenant, "BILL")
        bill_id = repo.insert_bill(conn, {
            "tenantId": tenant, "branchId": admission["branchId"],
            "admissionId": admission["id"], "patientId": admission["patientId"],
            "billNumber": number, "billType": bill_type, "periodFrom": days[0],
            "periodTo": days[-1], "subtotal": subtotal, "taxTotal": tax,
            "discountAmount": applied,
            "discountReason": discount["reason"].strip() if discount else None,
            "discountApprovedByUserId": user.id if discount else None, "netAmount": net,
            **addressee, "status": "Issued", "issuedByUserId": user.id, "issuedAt": now,
            "createdAt": now})
        repo.mark_charges_billed(conn, bill_id, [str(r["id"]) for r in open_lines])
        db.audit(conn, request, user, "CREATE", "ipd_bill", bill_id, {
            "admissionId": admission["id"], "billNumber": number, "billType": bill_type,
            "netAmount": num(net), "discountAmount": num(applied), "lines": len(open_lines),
            "payerType": addressee["payerType"],
            "corporateShare": num(addressee["corporateShare"])})
    issued = get_bill(request, user, bill_id)
    if issued["netAmount"] > 0:
        _notify_bill(request, tenant, issued)
    return issued


def _bill(conn, tenant: str, bill_id: str) -> dict:
    bill = repo.find_bill(conn, tenant, bill_id)
    if not bill:
        raise not_found("Bill not found")
    return bill


def get_bill(request: Request, user: User, bill_id: str) -> dict:
    tenant = user.tenant_id
    with _engine(request).connect() as conn:
        bill = _bill(conn, tenant, bill_id)
        admission = db.admission(conn, request, user, str(bill["admissionId"]))
        lines = _of(conn, "ipd_charges", tenant, "billId", bill_id,
                    ' ORDER BY "serviceDate", "postedAt"')
        payments = _of(conn, "ipd_payments", tenant, "billId", bill_id, ' ORDER BY "receivedAt"')
        place = repo.admission_place(conn, admission["id"])
        names = db.staff_names(conn, [
            bill["issuedByUserId"], bill["discountApprovedByUserId"],
            *(r["postedByUserId"] for r in lines), *(p["receivedByUserId"] for p in payments),
            admission["doctorId"]])
    numbers = {str(bill["id"]): bill["billNumber"]}
    return {
        **bill_summary(bill, payments, names),
        "lines": [charge_line(r, _reversed(lines), numbers, names) for r in lines],
        "payments": [payment_line(p, names) for p in payments],
        "patientName": place["fullName"], "patientUhid": place["patientNumber"],
        "admissionNumber": admission["admissionNumber"], "ward": place["ward"] or "",
        "bedNumber": place["bedNumber"], "admittedOn": iso_utc(admission["admittedOn"]),
        "dischargedOn": iso_utc(admission["dischargedOn"]),
        "doctorName": names.get(admission["doctorId"], "Doctor"),
    }


def _bill_admission(request: Request, user: User, bill_id: str) -> dict:
    with _engine(request).connect() as conn:
        bill = _bill(conn, user.tenant_id, bill_id)
        return db.admission(conn, request, user, str(bill["admissionId"]))


def cancel_bill(request: Request, user: User, bill_id: str, reason: str) -> dict:
    admission = _bill_admission(request, user, bill_id)
    with _engine(request).begin() as conn:
        ledger.lock_admission(conn, admission["id"])
        current = _bill(conn, user.tenant_id, bill_id)
        if current["status"] != "Issued":
            raise db.conflict("This bill is already cancelled")
        if repo.count_bill_payments(conn, bill_id):
            raise db.conflict(
                "Payments have been recorded against this bill, so it cannot be cancelled")
        repo.release_bill_charges(conn, bill_id)
        # NestJS binds this Date directly, so the column holds local wall-clock time.
        repo.cancel_bill(conn, bill_id, user.id, datetime.now(), reason.strip())
        db.audit(conn, request, user, "STATUS_CHANGE", "ipd_bill", bill_id,
                 {"status": "Cancelled", "billNumber": current["billNumber"]},
                 {"status": "Issued"})
    return get_bill(request, user, bill_id)


def pay_bill(request: Request, user: User, bill_id: str, dto: dict) -> dict:
    admission = _bill_admission(request, user, bill_id)
    tenant, now = user.tenant_id, db.utc_now()
    payer = dto.get("payer") or "Patient"
    amount, method = dto["amount"], dto["method"]
    with _engine(request).begin() as conn:
        ledger.lock_admission(conn, admission["id"])
        current = _bill(conn, tenant, bill_id)
        if current["status"] != "Issued":
            raise db.conflict("This bill is cancelled")
        payments = _of(conn, "ipd_payments", tenant, "billId", bill_id)
        if round2(float(current["netAmount"])
                  - sum(float(p["amount"]) for p in payments)) <= 0:
            raise db.conflict("This bill is already paid")
        dues = money.payer_dues(
            float(current["patientShare"]), float(current["corporateShare"]), False,
            [(p["payer"], float(p["amount"])) for p in payments])
        problem = money.payer_payment_problem(payer, method, amount, current["payerType"], dues)
        if problem:
            raise db.unprocessable(problem)
        if method == "Deposit":
            held = _held(conn, tenant, admission["id"])
            if amount > held + money.TOLERANCE:
                raise db.unprocessable(f"Only {db.fixed(held)} is held as deposit")
        receipt = ledger.next_number(conn, tenant, "RCT")
        created = repo.insert_payment(conn, {
            "tenantId": tenant, "branchId": admission["branchId"],
            "admissionId": admission["id"], "patientId": admission["patientId"],
            "billId": bill_id, "amount": amount, "method": method,
            "reference": _text(dto.get("reference")), "receiptNumber": receipt,
            "receivedByUserId": user.id, "receivedAt": now, "createdAt": now,
            "note": _text(dto.get("note")), "payer": payer})
        db.audit(conn, request, user, "CREATE", "ipd_payment", created,
                 {"admissionId": admission["id"], "billId": bill_id, "amount": num(amount),
                  "method": method, "receiptNumber": receipt, "payer": payer})
        saved = repo.get_payment(conn, created)
        names = db.staff_names(conn, [user.id])
    return payment_line(saved, names)


def list_tariffs(request: Request, user: User) -> list[dict]:
    with _engine(request).connect() as conn:
        rows = repo.list_active_tariffs(conn, user.tenant_id)
        names = db.staff_names(conn, [r["doctorId"] for r in rows])
    return [{"id": str(r["id"]), "chargeType": r["chargeType"], "doctorId": _id(r["doctorId"]),
             "doctorName": names.get(str(r["doctorId"])) if r["doctorId"] else None,
             "ratePerDay": num(r["ratePerDay"]), "gstPercent": num(r["gstPercent"])}
            for r in rows]


def upsert_tariff(request: Request, user: User, dto: dict) -> dict:
    doctor, kind = dto.get("doctorId"), dto["chargeType"]
    if doctor and kind != "DoctorVisit":
        raise db.unprocessable("Only a doctor-visit rate can be set for one doctor")
    rate, gst = dto["ratePerDay"], dto.get("gstPercent") or 0
    with _engine(request).begin() as conn:
        existing = repo.find_tariff_for(conn, user.tenant_id, kind, doctor)
        if existing:
            repo.save_tariff(conn, existing,
                             {"ratePerDay": rate, "gstPercent": gst, "isActive": True})
            tariff_id = str(existing["id"])
        else:
            tariff_id = repo.insert_tariff(conn, {
                "tenantId": user.tenant_id, "chargeType": kind, "doctorId": doctor,
                "ratePerDay": rate, "gstPercent": gst, "isActive": True})
        db.audit(conn, request, user, "UPDATE" if existing else "CREATE", "ipd_tariff",
                 tariff_id,
                 {"chargeType": kind, "doctorId": doctor, "ratePerDay": num(rate),
                  "gstPercent": num(gst)},
                 {"ratePerDay": num(existing["ratePerDay"])} if existing else None)
    return next(t for t in list_tariffs(request, user) if t["id"] == tariff_id)


def remove_tariff(request: Request, user: User, tariff_id: str) -> None:
    with _engine(request).begin() as conn:
        row = repo.find_tariff(conn, tariff_id, user.tenant_id)
        if not row:
            raise not_found("Tariff not found")
        repo.soft_delete_tariff(conn, tariff_id)
        db.audit(conn, request, user, "DELETE", "ipd_tariff", tariff_id, None,
                 {"chargeType": row["chargeType"], "ratePerDay": num(row["ratePerDay"])})


def sync_job(engine) -> None:
    """Every hour, post charges for everyone still admitted."""
    with engine.connect() as conn:
        active = repo.active_admissions(conn)
    posted = 0
    for row in active:
        try:
            posted += ledger.sync_admission(engine, str(row["id"]), str(row["tenantId"]))["posted"]
        except Exception as error:
            logger.error("Could not post charges for admission %s: %s", row["id"],
                         type(error).__name__)
    if posted:
        logger.info("Posted %s IPD charges across %s admissions", posted, len(active))
