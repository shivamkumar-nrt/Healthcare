"""Refill worklist, customer profile and the recall notice."""

import re
from datetime import UTC, date, datetime, timedelta

from app.core import pharmacy_refill as refill
from app.common.filters.errors import ApiError, not_found
from app.core.jsnum import local_iso
from app.core.pharmacy_common import entity, num
from app.core.pharmacy_values import js_round, round2
from app.modules.appointments.service.appointments_journey_service import parse_notes
from app.modules.prescription_fulfilment.service import prescription_fulfilment_service as fulfilment
from app.modules.pharmacy_worklists.repository import pharmacy_worklists_repository as repo
from app.modules.pharmacy_worklists.entity.pharmacy_worklists_entity import (
    NO_ALLERGY, PREGNANCY_NOT_RELEVANT, REFILL_LOOKBACK_DAYS,
)
from app.modules.prescription_fulfilment.service import prescription_fulfilment_rules_service as rules


def _alnum(value) -> str:
    return re.sub(r"[^a-z0-9]", "", str("" if value is None else value).lower())


def _day(value) -> str | None:
    return None if value is None else (value.isoformat()[:10] if hasattr(value, "isoformat")
                                       else str(value)[:10])


# ------------------------------------------------------------------ refill worklist

def refill_worklist(conn, tenant: str, query: dict) -> dict:
    today = (query.get("asOf") or "").strip() or datetime.now(UTC).date().isoformat()
    remind = query["remindDaysBefore"] if query.get("remindDaysBefore") is not None else 3
    since = f"{refill.add_days(today, -REFILL_LOOKBACK_DAYS)} 00:00:00"
    dispensed = repo.dispensed_transactions(conn, tenant, since)
    ids = list(dict.fromkeys(
        str(tx["referenceId"]) for tx in dispensed if tx["referenceId"]
        and re.fullmatch(r"[0-9a-fA-F-]{36}", str(tx["referenceId"]))))
    if not ids:
        return {"asOf": today, "due": [], "blocked": []}
    prescriptions = {str(p["appointmentId"]): p
                     for p in repo.prescriptions_by_appointment(conn, tenant, ids)}
    items: dict = {}
    for item in repo.prescription_items(
            conn, [str(p["id"]) for p in prescriptions.values()] or [None]):
        items.setdefault(str(item["prescriptionId"]), []).append(item)

    def occurred(tx):
        return local_iso(tx["transactionDate"])[:10]

    history: dict = {}
    for tx in dispensed:
        if tx["referenceId"]:
            history.setdefault(f"{tx['referenceId']}|{tx['medicineId']}", []).append(
                {"dispensedOn": occurred(tx), "quantity": float(tx["quantity"] or 0)})

    due, blocked, seen = [], [], set()
    for tx in dispensed:
        key = f"{tx['referenceId']}|{tx['medicineId']}"
        if key in seen or not tx["referenceId"]:
            continue
        seen.add(key)
        prescription = prescriptions.get(str(tx["referenceId"]))
        if not prescription:
            continue
        if query.get("branchId") and str(prescription["branchId"] or "") != query["branchId"].lower():
            continue
        wanted = _alnum(tx["medicineName"] or "__none__")
        line = next((i for i in items.get(str(prescription["id"]), [])
                     if wanted in _alnum(i["medication"] or "")), None)
        on = occurred(tx)
        qty = float(tx["quantity"] or 0)
        estimate = refill.estimate_run_out(qty, line and line["frequency"],
                                           line and line["dosage"], on)
        authorised, until = refill.resolve_refill_authorisation(
            line and line["refillCount"], line and _day(line["refillValidUntil"]),
            line and line["refills"])
        used = refill.count_refills_used(
            history.get(key, []), rules.line_quantity(line["quantity"]) if line else None)
        verdict = refill.assess_refill(estimate["runOutDate"], today, remind, authorised, used,
                                       until)
        if not verdict["isDue"]:
            continue
        row = {"prescriptionId": str(prescription["id"]),
               "consultationId": str(prescription["appointmentId"]),
               "patientId": str(prescription["patientId"]) if prescription["patientId"] else None,
               "patientName": prescription["fullName"], "medicineId": str(tx["medicineId"]),
               "medicineName": tx["medicineName"], "dispensedOn": on, "dispensedQty": num(qty),
               "runOutDate": estimate["runOutDate"], "daysUntilRunOut": verdict["daysUntilRunOut"],
               "interpretation": estimate["interpretation"], "refillsAuthorised": authorised,
               "refillsUsed": used, "validUntil": until}
        if verdict["allowed"]:
            due.append(row)
        else:
            blocked.append({**row, "blockedReason": verdict["blockedReason"],
                            "requiresReviewAppointment": verdict["requiresReviewAppointment"]})
    return {"asOf": today, "remindDaysBefore": remind, "due": due, "blocked": blocked}


# ------------------------------------------------------------------ customer profile

def _account(bills: list, wallet: float) -> dict:
    outstanding, oldest = 0.0, None
    today = date.today()
    for bill in bills:
        due = bill["dueAmount"] or 0
        if due <= 0:
            continue
        outstanding += due
        if bill["invoiceDate"]:
            days = (today - date.fromisoformat(bill["invoiceDate"])).days
            if oldest is None or days > oldest:
                oldest = days

    def r2(value):
        return js_round(value * 100) / 100
    return {"outstanding": num(r2(outstanding)), "oldestDueDays": oldest,
            "walletBalance": num(r2(wallet or 0)), "netPosition": num(r2(r2(wallet or 0) - outstanding))}


def _figures(account: dict, bill_count: int, lifetime: float, last_visit) -> list:
    outstanding = account["outstanding"]
    tone = "plain" if outstanding <= 0 else ("bad" if (account["oldestDueDays"] or 0) > 30 else "warn")
    return [
        {"key": "lifetime", "label": "Bought to date", "value": lifetime, "kind": "money"},
        {"key": "bills", "label": "Bills", "value": bill_count, "kind": "count"},
        {"key": "outstanding", "label": "Outstanding", "value": outstanding, "kind": "money",
         "tone": tone},
        {"key": "wallet", "label": "Advance held", "value": account["walletBalance"],
         "kind": "money"},
        {"key": "lastVisit", "label": "Last bill", "value": last_visit, "kind": "date"}]


def _allergies(*sources) -> list:
    seen, result = set(), []
    for source in sources:
        for raw in source or []:
            value = str(raw if raw is not None else "").strip()
            if not value or NO_ALLERGY.fullmatch(value):
                continue
            if value.lower() not in seen:
                seen.add(value.lower())
                result.append(value)
    return result


def _clinical_alerts(conn, tenant: str, patient: dict) -> dict:
    notes = repo.recent_prescription_notes(conn, tenant, patient["id"])
    noted = [a for row in notes for a in parse_notes(row["additionalNotes"])[2]]
    pregnancy = (patient.get("pregnancyStatus") or "").strip() or None
    return {"allergies": _allergies(patient.get("allergies"), noted or None),
            "pregnancyStatus": None if not pregnancy or PREGNANCY_NOT_RELEVANT.fullmatch(pregnancy)
            else pregnancy}


def _doctor_name(first, last, email) -> str:
    return f"{first or ''} {last or ''}".strip() or email or "Doctor"


def customer_profile(engine, tenant: str, patient_id: str) -> dict:
    with engine.connect() as conn:
        if not repo.has_tenant_link(conn, tenant, patient_id):
            raise not_found("Customer not found.")
        patient = repo.find_patient(conn, patient_id)
        if not patient:
            raise not_found("Customer not found.")
        sales = repo.patient_sales(conn, tenant, patient_id)
        sale_ids = [str(s["id"]) for s in sales]
        sale_items = repo.sale_items(conn, sale_ids) if sales else []
        by_sale: dict = {}
        for item in sale_items:
            by_sale.setdefault(str(item["saleId"]), []).append(item)

        bills = [{
            "saleId": str(s["id"]), "code": s["code"], "invoiceNumber": s["invoiceNumber"],
            "invoiceDate": _day(s["invoiceDate"]), "totalAmount": num(s["totalAmount"]),
            "paidAmount": num(s["paidAmount"]), "dueAmount": num(s["dueAmount"]),
            "paymentStatus": s["paymentStatus"], "itemCount": len(by_sale.get(str(s["id"]), []))}
            for s in sales]
        by_medicine: dict = {}
        for sale in sales:
            sold_on = _day(sale["invoiceDate"])
            for item in by_sale.get(str(sale["id"]), []):
                key = str(item["medicineId"])
                line = by_medicine.get(key)
                if line:
                    line["totalQty"] += num(item["qty"])
                    line["timesBought"] += 1
                    if sold_on and (not line["lastBoughtOn"] or sold_on > line["lastBoughtOn"]):
                        line["lastBoughtOn"] = sold_on
                else:
                    by_medicine[key] = {
                        "medicineId": key, "medicineName": item["medicineName"],
                        "totalQty": num(item["qty"]), "salesUnitLabel": None,
                        "purchaseUnitLabel": None, "unitsPerPurchaseUnit": 1,
                        "lastBoughtOn": sold_on, "timesBought": 1}
        if by_medicine:
            for m in repo.medicine_units(conn, tenant, list(by_medicine)):
                line = by_medicine[str(m["id"])]
                line["salesUnitLabel"] = m["salesUnitLabel"] or None
                line["purchaseUnitLabel"] = m["purchaseUnitLabel"] or None
                line["unitsPerPurchaseUnit"] = max(1, num(m["unitsPerPurchaseUnit"]) or 1)

        notes = repo.credit_notes(conn, tenant, patient_id)
        tenders = repo.sale_payments(conn, tenant, sale_ids) if sales else []
        refills = repo.refill_confirmations(conn, tenant, patient_id)
        deliveries = repo.deliveries(conn, tenant, patient_id)
        wallet = float(repo.wallet_total(conn, tenant, patient_id))
        prescriptions = _prescriptions(conn, engine, tenant, patient_id)
        alerts = _clinical_alerts(conn, tenant, patient)

    account = _account(bills, wallet)
    lifetime = num(js_round(sum(b["totalAmount"] for b in bills) * 100) / 100)
    now = datetime.now()
    return {
        "customer": {
            "id": str(patient["id"]), "code": patient["patientNumber"], "name": patient["fullName"],
            "mobile": patient["phone"], "alternateMobile": patient.get("alternatePhone"),
            "email": patient["email"], "gender": patient["gender"],
            "dateOfBirth": _day(patient["dateOfBirth"]), "address": patient["address"],
            "city": patient["city"], "pincode": patient["pincode"],
            "whatsappConsent": patient.get("whatsappConsent") is True,
            "preferredLanguage": patient.get("preferredLanguage")},
        "figures": _figures(account, len(bills), lifetime, bills[0]["invoiceDate"] if bills else None),
        "account": account, "bills": bills,
        "medicines": sorted(by_medicine.values(), key=lambda m: -m["totalQty"]),
        "returns": [{"id": str(n["id"]), "noteNumber": n["noteNumber"], "noteDate": _day(n["noteDate"]),
                     "totalAmount": num(n["totalAmount"]), "refundedAmount": num(n["refundedAmount"]),
                     "adjustedAgainstDueAmount": num(n["adjustedAgainstDueAmount"]),
                     "reason": n["reason"]} for n in notes],
        "payments": [{"id": str(t["id"]), "saleId": str(t["saleId"]), "method": t["method"],
                      "amount": num(t["amount"]), "entryType": t["entryType"],
                      "collectedOn": _day(t["collectedOn"]), "createdAt": entity(t)["createdAt"]}
                     for t in tenders],
        "refills": [{"id": str(r["id"]), "medicineName": r["medicineName"],
                     "runOutDate": _day(r["runOutDate"]),
                     "status": "Confirmed" if r["confirmedAt"]
                     else ("Lapsed" if r["expiresAt"] and r["expiresAt"] < now else "Awaiting reply"),
                     "confirmedAt": entity(r)["confirmedAt"]} for r in refills],
        "deliveries": [{"id": str(d["id"]), "code": d["code"], "status": d["status"],
                        "address": d["address"], "scheduledFor": _day(d["scheduledFor"]),
                        "courier": d["courier"]} for d in deliveries],
        "prescriptions": prescriptions, "clinicalAlerts": alerts}


def _prescriptions(conn, engine, tenant: str, patient_id: str) -> list:
    rows = repo.prescribed_consultations(conn, tenant, patient_id)
    result = []
    for row in rows:
        done = fulfilment.consultation_fulfilment(engine, tenant, str(row["appointmentId"]))
        result.append({
            "id": done["prescriptionId"], "consultationId": done["consultationId"],
            "date": entity(row)["appointmentDate"],
            "doctorName": _doctor_name(row["firstName"], row["lastName"], row["doctorEmail"]),
            "status": done["status"],
            "items": [{"medication": l["medication"], "dosage": l["dosage"],
                       "frequency": l["frequency"], "duration": l["duration"],
                       "matchedMedicineId": l["matchedMedicineId"],
                       "prescribedQty": l["prescribedQty"], "dispensedQty": l["dispensedQty"],
                       "pendingQty": l["pendingQty"], "salesUnitLabel": l["matchedSalesUnitLabel"],
                       "refillsRemaining": l["refillsRemaining"]} for l in done["lines"]]})
    return result


# ------------------------------------------------------------------ recall notice

def recall_notice(engine, user, query: dict) -> dict:
    """sendRecallNotice: message everyone a batch reached; the ones who cannot be reached are
    handed to the call list."""
    from app.core import pharmacy_notices as notices
    from app.core import pharmacy_pos_price as price
    from app.modules.pharmacy_core_patients.service import pharmacy_core_patients_service as traced
    tenant = user.tenant_id
    with engine.connect() as conn:
        trace = traced.trace(conn, tenant, query)
        profile = price.gst_profile(conn, tenant, None) or {}
    clinic = profile.get("tradeName")
    if clinic is None:
        clinic = profile.get("legalName")
    clinic = "the clinic" if clinic is None else clinic
    first = trace["batches"][0] if trace["batches"] else None
    batch_no = first["batchNo"] if first and first["batchNo"] is not None else query.get("batchNo")
    medicine = first["medicineName"] if first and first["medicineName"] is not None \
        else "a medicine"
    shown = "\u2014" if batch_no is None else batch_no
    sent, unreachable, seen = 0, [], set()
    for row in trace["patients"]:
        key = row["patientId"] or f"walkin:{row['mobile'] if row['mobile'] is not None else row['saleId']}"
        if key in seen:
            continue
        seen.add(key)
        patient = None
        if row["patientId"]:
            with engine.connect() as conn:
                patient = repo.find_patient_by_id(conn, row["patientId"])
        name = patient["fullName"] if patient and patient["fullName"] is not None \
            else row["patientName"]
        phone = patient["phone"] if patient and patient["phone"] is not None else row["mobile"]
        title, message = notices.recall_message(
            name if name is not None else "there", medicine, shown, clinic,
            patient["preferredLanguage"] if patient and patient["preferredLanguage"] is not None
            else "en")
        candidates, skipped = notices.plan_for(patient, row["mobile"])
        who = {"patientId": row["patientId"], "patientName": row["patientName"],
               "mobile": row["mobile"]}
        if not candidates:
            unreachable.append({**who, "reason": skipped[0][1] if skipped else "no_channel"})
            notices.escalate_to_call_list(
                engine, tenant, name, phone, "Pharmacy batch recall",
                f"Recall for {medicine}, batch {shown}. No message channel available.")
            continue
        delivered = False
        for channel, address in candidates:
            status = notices.deliver(
                engine, tenant, "pharmacy_batch_recall", channel, address, title, message,
                template_key="batch_recall", log_type="pharmacy_batch", log_id=batch_no,
                patient_id=patient["id"] if patient else None, user_id=user.id,
                entity_type="pharmacy_batch_recall",
                entity_id=f"{'batch' if batch_no is None else batch_no}:{key}",
                source="pharmacy")
            if status == "SENT":
                delivered = True
                if patient:
                    notices.log_patient_message(
                        engine, tenant, patient["id"], channel, title,
                        f"Recall notice for {medicine}, batch {shown}.", "pharmacy_batch_recall",
                        user.id)
                break
        if delivered:
            sent += 1
        else:
            unreachable.append({**who, "reason": "send_failed"})
            notices.escalate_to_call_list(
                engine, tenant, name, phone, "Pharmacy batch recall",
                f"Recall for {medicine}, batch {shown}. Message could not be delivered.")
    return {"batchNo": batch_no, "sent": sent, "unreachable": unreachable}

_ = (round2, timedelta, rules)
