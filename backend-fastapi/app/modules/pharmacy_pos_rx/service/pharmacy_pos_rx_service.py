"""TenantPharmacyService: the prescription queue and dispensing a prescription."""

import math
from datetime import date, timedelta

from fastapi import Request
from sqlalchemy.engine import Connection

from app.core import pharmacy_allocate as allocate
from app.core import pharmacy_pos_price as price
from app.core import pharmacy_pos_rules as rules
from app.core import pharmacy_pos_view as view
from app.core import pharmacy_rx as rx
from app.core import pharmacy_rx_alerts as alerts
from app.core import pharmacy_stock as stock
from app.common.guards.auth import User
from app.common.filters.errors import bad_request, not_found
from app.core.jsnum import local_iso
from app.core.pharmacy_values import utc_today
from app.modules.pharmacy_pos_rx.repository import pharmacy_pos_rx_repository as repo
from app.modules.pharmacy_pos_rx.entity.pharmacy_pos_rx_entity import CARRY_OVER_DAYS, SORTS


def _iso_or_today(value: str | None) -> str:
    value = (value or "").strip()
    if not value:
        return utc_today()
    if not (len(value) == 10 and value[4] == "-" and value[7] == "-"
            and value.replace("-", "").isdigit()):
        raise bad_request("Date must be in YYYY-MM-DD format.")
    return value


def _doctor(first, last, email) -> str:
    return f"{first or ''} {last or ''}".strip() or email or "Doctor"


def _open_reorders(conn: Connection, tenant: str, branch_id) -> list:
    return repo.open_reorders(conn, tenant, branch_id)


def _user_branch(conn: Connection, user: User) -> str | None:
    profile = repo.user_branch(conn, user.id, user.tenant_id)
    return str(profile["branchId"]) if profile and profile["branchId"] else None


def _lines(conn: Connection, tenant: str, row: dict, refill: bool, allergies: list,
           medicines: list, fresh: list | None) -> dict | None:
    """One prescription's fulfilment, each line carrying the allergies it may trigger."""
    items = rx.prescription_items(conn, row["id"])
    found = rx.compute(conn, tenant, row, row["patientId"], items, medicines, refill, None, fresh)
    if not found:
        return None
    by_id = {m["id"]: m for m in medicines}
    for line, item in zip(found["lines"], items):
        medicine = by_id.get(line["matchedMedicineId"]) or {"name": item["medication"]}
        line["allergyFlags"] = alerts.flags(allergies, medicine) if allergies else []
    return found


def _project(conn: Connection, tenant: str, rows: list, reorders: list, rx_tenant: str,
             fresh: list) -> list:
    if not rows:
        return []
    by_prescription = {str(r["prescriptionId"]): r for r in reorders}
    clinical = alerts.clinical_alerts(conn, rx_tenant, [r["patientId"] for r in rows])
    medicines = rx.active_medicines(conn, tenant)
    out = []
    for row in rows:
        alert = clinical.get(str(row["patientId"]))
        reorder = by_prescription.get(str(row["id"]))
        found = _lines(conn, tenant, row, str(row["id"]) in by_prescription,
                       (alert or {}).get("allergies") or [], medicines, fresh)
        if not found:  # a prescription with no lines is not in the queue
            continue
        items = [{
            "id": line["id"], "medication": line["medication"], "dosage": line["dosage"],
            "frequency": line["frequency"], "duration": line["duration"],
            "instructions": line["instructions"], "type": line["type"],
            "prescribedQty": line["prescribedQty"], "dispensedQty": line["dispensedQty"],
            "pendingQty": line["pendingQty"], "matchedMedicineId": line["matchedMedicineId"],
            "matchedMedicineCode": line["matchedMedicineCode"],
            "salesUnitLabel": line["matchedSalesUnitLabel"],
            "purchaseUnitLabel": line["matchedPurchaseUnitLabel"],
            "unitsPerPurchaseUnit": line["matchedUnitsPerPurchaseUnit"],
            "prescribedQtyBasis": line["prescribedQtyBasis"],
            "prescribedQtySource": line["prescribedQtySource"],
            "maxDispensableQty": line["maxDispensableQty"], "returnedQty": line["returnedQty"],
            "refillsAuthorised": line["refillsAuthorised"],
            "refillsRemaining": line["refillsRemaining"],
            "refillValidUntil": line["refillValidUntil"],
            "allergyFlags": line["allergyFlags"]} for line in found["lines"]]
        out.append({
            "id": str(row["id"]), "consultationId": str(row["appointmentId"]),
            "patientId": str(row["patientId"]), "patientNumber": row["patientNumber"] or "",
            "patientName": row["fullName"] or "Unknown",
            "branchId": str(row["branchId"]) if row["branchId"] else None,
            "branchName": row["branchName"],
            "doctorName": _doctor(row["firstName"], row["lastName"], row["doctorEmail"]),
            "department": row["department"] or "", "date": str(row["appointmentDate"]),
            "time": row["startTime"], "status": found["status"],
            "totalPendingQty": sum(i["pendingQty"] for i in items), "items": items,
            "reorderRequestId": str(reorder["id"]) if reorder else None,
            "reorderRequestedAt": local_iso(reorder["requestedAt"]) if reorder else None,
            "reorderFulfilmentMode": (reorder["fulfilmentMode"] or "pickup") if reorder else None,
            "reorderDeliveryAddress": reorder["deliveryAddress"] if reorder else None,
            "reorderDeliveryPhone": (reorder["deliveryPhone"] or row["phone"] or None)
            if reorder else None,
            "allergies": (alert or {}).get("allergies") or [],
            "pregnancyStatus": (alert or {}).get("pregnancyStatus")})
    return out


def list_pending(conn: Connection, user: User, query: dict, fresh: list) -> tuple:
    """listPendingPrescriptions: (rows, meta, links)."""
    tenant = user.tenant_id
    page = max(1, int(query.get("page") or 1))
    limit = min(100, max(1, int(query.get("limit") or 10)))
    day = _iso_or_today(query.get("date"))
    search = (query.get("search") or "").strip().lower()
    source = view.prescription_source(conn, tenant)
    branch = None if source["hostBranchIds"] is not None else (
        (query.get("branchId") or "").strip() or _user_branch(conn, user))
    sort_field, _, sort_dir = (query.get("sortBy") or "").strip().partition(":")
    column = SORTS.get(sort_field.strip(), 'a."startTime"')
    direction = "DESC" if sort_dir.upper() == "DESC" else "ASC"
    start = (date.fromisoformat(day) - timedelta(days=CARRY_OVER_DAYS)).isoformat() \
        if day == utc_today() else day
    rows = repo.pending_rows(conn, source, branch, start, day, search, column, direction)
    reorders = [] if source["hostBranchIds"] is not None else _open_reorders(conn, tenant, branch)
    seen = {str(r["id"]) for r in rows}
    missing = list(dict.fromkeys(str(r["prescriptionId"]) for r in reorders
                                 if str(r["prescriptionId"]) not in seen))
    extra = repo.prescriptions_by_ids(conn, tenant, missing) if missing else []
    projected = _project(conn, tenant, rows + extra, reorders, source["tenantId"], fresh)
    wanted = query.get("status")
    filtered = [p for p in projected if p["status"] == wanted] if wanted is not None else [
        p for p in projected if p["status"] != "Dispensed" or p["reorderRequestId"]]
    total = len(filtered)
    pages = 1 if total == 0 else math.ceil(total / limit)
    current = min(page, pages)
    first = (current - 1) * limit
    meta = {"itemsPerPage": limit, "totalItems": total, "currentPage": current,
            "totalPages": pages, "sortBy": [], "searchBy": [], "search": "", "select": []}
    links = {"first": "", "previous": "" if current > 1 else None, "current": "",
             "next": "" if current < pages else None, "last": ""}
    return filtered[first:first + limit], meta, links


def _pending_by_medicine(conn: Connection, tenant: str, prescription: dict, patient_id) -> dict:
    """resolvePrescriptionPendingByMedicine (a refill allowed): what a fill may carry."""
    items = rx.prescription_items(conn, prescription["id"])
    found = rx.compute(conn, tenant, prescription, patient_id, items,
                       rx.active_medicines(conn, tenant), True)
    if not found or not any(line["matchedMedicineId"] for line in found["lines"]):
        raise bad_request("Prescription has no resolvable pharmacy medicines to dispense.")
    pending: dict = {}
    for line in found["lines"]:
        if line["matchedMedicineId"]:
            limit = line["maxDispensableQty"]
            pending[line["matchedMedicineId"]] = pending.get(line["matchedMedicineId"], 0) + (
                math.inf if limit is None else limit)
    return pending


def dispense(conn: Connection, request: Request, user: User, consultation_id: str,
             body: dict) -> dict:
    """dispensePrescriptionWithin."""
    tenant = user.tenant_id
    source = view.prescription_source(conn, tenant)
    prescription = repo.dispense_prescription(conn, source["tenantId"], consultation_id)
    if not prescription or not view.branch_served(source, prescription["visitBranchId"]):
        raise not_found("Consultation prescription not found.")
    if prescription["signed"] not in ("prescribed", "dispensed"):
        raise bad_request("This prescription has not been signed by the doctor yet.")
    pending = _pending_by_medicine(conn, tenant, prescription, prescription["visitPatientId"])
    wanted: dict = {}
    for item in body["items"]:
        wanted[item["medicineId"]] = wanted.get(item["medicineId"], 0) + int(item["qty"])
    medicines = price.medicines(conn, tenant, [{"medicineId": m} for m in wanted])
    for medicine_id, qty in wanted.items():
        allowed = pending.get(medicine_id.lower(), pending.get(medicine_id, 0))
        if allowed <= 0:
            raise bad_request("Dispense line includes medicine not pending for this prescription.")
        if qty > allowed:
            raise bad_request("Dispensed quantity cannot exceed pending prescribed quantity.")
    location = rules.stock_location(conn, tenant, body.get("pharmacyId"))
    allocations = [allocate.resolve(conn, tenant, medicines[item["medicineId"].lower()], item,
                                    location) for item in body["items"]]
    for item, allocation in zip(body["items"], allocations):
        medicine = medicines[item["medicineId"].lower()]
        for taken in allocation["allocations"]:
            stock.apply_batch_delta(conn, user, medicine, taken["batchId"], taken["qty"], {
                "type": "Dispensed", "referenceType": "Prescription",
                "referenceId": consultation_id,
                "referenceCode": (item.get("referenceCode") or "").strip() or str(prescription["id"]),
                "reason": "Dispensed against OPD prescription",
                "notes": (item.get("notes") or "").strip() or None,
                "unitPrice": medicine["sellingPrice"], "location": location,
                "fefoOverrideReason": allocation["overrideReason"],
                "fefoOverrideNote": allocation["overrideNote"]})
    rx.sync_after_dispense(conn, tenant, consultation_id, user.id)
    return {"consultationId": consultation_id, "dispensedItems": len(body["items"])}
