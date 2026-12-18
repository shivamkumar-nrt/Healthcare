"""A counter bill billed against a prescription: which one, what is left, who prescribed."""

import logging
import math
from datetime import date, timedelta

from sqlalchemy.engine import Connection

from app.core import pharmacy_pos_rules as rules
from app.core import pharmacy_pos_view as view
from app.core import pharmacy_rx as rx
from app.common.guards.auth import User
from app.common.filters.errors import bad_request, not_found
from app.core.pharmacy_common import insert, next_code, num
from app.core.pharmacy_values import round2, utc_today
from app.modules.pharmacy_pos_rx.repository import pharmacy_pos_rx_checkout_repository as repo
from app.modules.pharmacy_pos_rx.entity.pharmacy_pos_rx_entity import LOOKBACK_DAYS
from app.modules.pharmacy_pos_rx.service.pharmacy_pos_rx_service import _pending_by_medicine

logger = logging.getLogger(__name__)


def _lower(value) -> str | None:
    return str(value).lower() if value else None


def _named(conn: Connection, user: User, body: dict) -> dict:
    """resolveNamedPrescriptionContext."""
    if body["customerType"] != "patient" or not body.get("patientId"):
        raise bad_request("A prescription can only be billed to the patient it was written for."
                          " Select the patient first.")
    source = view.prescription_source(conn, user.tenant_id)
    if body.get("consultationId"):
        row = repo.context_by_consultation(conn, source["tenantId"], body["consultationId"])
    else:
        row = repo.context_by_prescription(conn, source["tenantId"], body["prescriptionId"])
    if not row or not view.branch_served(source, row["visitBranchId"]):
        raise not_found("Consultation prescription not found.")
    if body.get("prescriptionId") and str(row["id"]) != _lower(body["prescriptionId"]):
        raise bad_request("Prescription context does not match consultation prescription.")
    patient = _lower(body["patientId"])
    if str(row["patientId"]) != patient or str(row["visitPatientId"]) != patient:
        raise bad_request("This prescription was written for a different patient.")
    if row["signed"] not in ("prescribed", "dispensed"):
        raise bad_request("This prescription has not been signed by the doctor yet.")
    return {"consultationId": str(row["appointmentId"]), "prescriptionId": str(row["id"]),
            "doctorId": str(row["doctorId"]) if row["doctorId"] else None,
            "pendingByMedicine": _pending_by_medicine(conn, user.tenant_id, row,
                                                      row["visitPatientId"])}


def _requested(items: list) -> dict:
    wanted: dict = {}
    for item in items:
        key = _lower(item.get("substitutedForMedicineId") or item["medicineId"])
        wanted[key] = wanted.get(key, 0) + item["qty"]
    return wanted


def _allowed(found: dict) -> dict:
    """buildPrescriptionPendingQtyByMedicine, from one prescription's fulfilment lines."""
    pending: dict = {}
    for line in found["lines"]:
        if not line["matchedMedicineId"] or line["pendingQty"] <= 0:
            continue
        limit = line["maxDispensableQty"]
        pending[line["matchedMedicineId"]] = pending.get(line["matchedMedicineId"], 0) + (
            math.inf if limit is None else limit)
    return pending


def resolve_context(conn: Connection, user: User, body: dict) -> dict | None:
    """resolvePosPrescriptionCheckoutContext: the named prescription, or the one that fits."""
    if body.get("consultationId") or body.get("prescriptionId"):
        return _named(conn, user, body)
    if body["customerType"] != "patient" or not body.get("patientId"):
        return None
    tenant = user.tenant_id
    source = view.prescription_source(conn, tenant)
    today = utc_today()
    rows = repo.patient_prescriptions(
        conn, source, body["patientId"], today,
        (date.fromisoformat(today) - timedelta(days=LOOKBACK_DAYS)).isoformat())
    wanted = _requested(body["items"])
    medicines = rx.active_medicines(conn, tenant)
    found = []
    for row in rows:
        result = rx.compute(conn, tenant, row, row["visitPatientId"],
                            rx.prescription_items(conn, row["id"]), medicines)
        if not result or result["status"] == "Dispensed":
            continue
        if source["hostBranchIds"] is None and body.get("branchId") \
                and str(row["visitBranchId"]) != _lower(body["branchId"]):
            continue
        pending = _allowed(result)
        if all(pending.get(key, 0) >= qty for key, qty in wanted.items()):
            found.append((row, pending))
    if len(found) != 1:
        return None
    row, pending = found[0]
    return {"consultationId": str(row["appointmentId"]), "prescriptionId": str(row["id"]),
            "doctorId": str(row["doctorId"]) if row["doctorId"] else None,
            "pendingByMedicine": pending}


def assert_substitution(conn: Connection, tenant: str, prescribed: str, substitute: str) -> dict:
    """assertSubstitutionAllowed (checkSubstitution)."""
    approvals = repo.approvals_for(conn, tenant, prescribed)

    def pair(a, b):
        return next((x for x in approvals if str(x["prescribedMedicineId"]) == a
                     and str(x["substituteMedicineId"]) == b), None)

    forward, reverse = pair(prescribed, substitute), pair(substitute, prescribed)
    if prescribed == substitute:
        raise bad_request("That is the medicine that was prescribed.")
    if forward and forward["isActive"]:
        return {"substitutionId": str(forward["id"]), "approvedByName": forward["approvedByName"]}
    if reverse and reverse["isActive"] and reverse["isBidirectional"]:
        return {"substitutionId": str(reverse["id"]), "approvedByName": reverse["approvedByName"]}
    if reverse and reverse["isActive"]:
        raise bad_request("This pair is approved the other way round only. Ask the prescriber to"
                          " approve it in this direction.")
    if forward:
        raise bad_request("This substitution was withdrawn. It was approved by"
                          f" {forward['approvedByName']}.")
    raise bad_request("No prescriber has approved this substitution. Dispense what was written,"
                      " or ask the doctor to approve the alternative.")


def substitutions(conn: Connection, tenant: str, body: dict, context: dict | None) -> dict:
    """resolveCheckoutSubstitutions: {substitute medicine id: what the line records}."""
    swapped = [i for i in body["items"] if i.get("substitutedForMedicineId")]
    result: dict = {}
    if not swapped:
        return result
    if not context:
        raise bad_request("A substitute can only be billed against a prescription.")
    ids = list(dict.fromkeys(_lower(i["substitutedForMedicineId"]) for i in swapped))
    prescribed = {str(r["id"]): r for r in repo.medicines_by_ids(conn, tenant, ids)}
    for item in swapped:
        original_id = _lower(item["substitutedForMedicineId"])
        if original_id == _lower(item["medicineId"]):
            raise bad_request("A medicine cannot be a substitute for itself.")
        original = prescribed.get(original_id)
        if not original:
            raise bad_request("The prescribed medicine for a substitution was not found.")
        verdict = assert_substitution(conn, tenant, original_id, _lower(item["medicineId"]))
        result[_lower(item["medicineId"])] = {
            "substitutedForMedicineId": original_id,
            "substitutedForName": " ".join(p for p in (original["name"], original["strength"])
                                           if p),
            "substitutionId": verdict["substitutionId"]}
    return result


def check_line(medicine: dict, item: dict, context: dict | None) -> None:
    """The pending-quantity gate each line passes when the bill is against a prescription."""
    if not context:
        return
    pending = context["pendingByMedicine"]
    key = _lower(item.get("substitutedForMedicineId") or item["medicineId"])
    allowed = pending.get(key, 0)
    if allowed <= 0:
        if rules.prescription_only(medicine):
            raise bad_request(f"{medicine['name']} has nothing left to give on this prescription."
                              " A prescription-only medicine cannot be added to it.")
    elif item["qty"] > allowed:
        raise bad_request("Checkout quantity cannot exceed pending prescribed quantity.")


def prescriber(conn: Connection, user: User, body: dict, context: dict | None) -> dict | None:
    """resolvePosPrescriber: a linked prescription names its own doctor."""
    if not (context and context["doctorId"]):
        return rules.prescriber(conn, user, body)
    typed = (body.get("doctorName") or "").strip() or None
    registration = (body.get("doctorRegistrationNo") or "").strip() or None
    profile = repo.doctor_profile(conn, context["doctorId"])
    name = " ".join(p for p in (profile["firstName"], profile["lastName"]) if p).strip() \
        if profile else None
    return {"doctorId": context["doctorId"], "outsideDoctorId": None, "name": name or typed,
            "registrationNo": ((profile["licenseNo"] or "").strip() or None if profile else None)
            or registration}


def apply_substitutions(conn: Connection, sale_id, found: dict) -> None:
    for medicine_id, swap in found.items():
        repo.set_item_substitution(conn, sale_id, medicine_id, swap)


def open_refill_delivery(conn: Connection, user: User, consultation_id: str, sale: dict) -> None:
    """openRefillDeliveryForSale: a portal refill sent home goes on the delivery register."""
    try:
        with conn.begin_nested():
            source = view.prescription_source(conn, user.tenant_id)
            if source["hostBranchIds"] is not None:
                return
            request = repo.pending_delivery_request(conn, source["tenantId"], consultation_id)
            address = ((request or {}).get("deliveryAddress") or "").strip()
            if not request or not address:
                return
            patient = repo.patient_contact(conn, request["patientId"])
            live = repo.live_delivery(conn, user.tenant_id, sale["id"])
            if live:
                return
            phone = request["deliveryPhone"] or (patient or {}).get("phone")
            insert(conn, "pharmacy_deliveries", {
                "tenantId": user.tenant_id, "branchId": sale["branchId"],
                "code": next_code(conn, user.tenant_id, "DLV"), "saleId": sale["id"],
                "patientId": sale["patientId"], "reorderRequestId": request["id"],
                "recipientName": ((patient or {}).get("fullName") or "Patient").strip()[:180]
                or "Patient",
                "recipientPhone": phone[:20] if phone else None, "address": address,
                "status": "Pending", "deliveryCharge": 0,
                "codAmount": round2(max(0, num(sale["dueAmount"]))), "createdByUserId": user.id,
                "notes": "Portal refill: the patient asked for home delivery."})
    except Exception as error:  # never fails the bill; the delivery is booked by hand
        logger.warning("Could not open the home delivery for bill %s: %s", sale["id"],
                       type(error).__name__)
