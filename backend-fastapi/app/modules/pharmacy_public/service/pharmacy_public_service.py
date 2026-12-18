"""confirmRefillByToken and requestRefillDeliveryByToken of TenantPharmacyService."""

import hashlib
import logging
import re
from datetime import datetime

from sqlalchemy.engine import Engine

from app.common.filters.errors import bad_request, not_found
from app.core.pharmacy_orders import tell_staff
from app.modules.pharmacy_public.repository import pharmacy_public_repository as repo
from app.modules.pharmacy_public.entity.pharmacy_public_entity import DISPENSE_PERMISSION, INVALID
from app.modules.prescription_fulfilment.service import prescription_fulfilment_rules_service as rules
from app.modules.prescription_fulfilment.service import prescription_fulfilment_service as fulfilment

logger = logging.getLogger("klinivate")


def _find_link(conn, token) -> dict:
    digest = hashlib.sha256(str(token if token is not None else "").encode()).hexdigest()
    row = repo.find_link_by_hash(conn, digest)
    # Plain `timestamp` columns hold the server's local time (the NestJS driver's reading).
    if not row or row["expiresAt"] < datetime.now():
        raise not_found(INVALID)
    return row


def _offers_delivery(conn, row: dict) -> bool:
    """refillLinkOffersDelivery: the clinic delivers and the request is still waiting."""
    if not row["reorderRequestId"]:
        return False
    try:
        pending = repo.find_pending_request(conn, row["reorderRequestId"], row["tenantId"])
        if not pending:
            return False
        return repo.allows_home_delivery(conn, row["tenantId"])
    except Exception:
        return False


def reorder_eligible(engine: Engine, tenant: str, prescription_id) -> bool | None:
    """getReorderEligibility for one prescription: None when it has no lines to judge."""
    with engine.connect() as conn:
        found = repo.find_prescription(conn, tenant, prescription_id)
        if not found:
            return None
        consultation = found[0]["appointmentId"]
        items = repo.prescription_items(conn, found[0]["id"])
        if not items:
            return None
        medicines = repo.active_medicines(conn, tenant)
        by_id = {m["id"]: m for m in medicines}
        items.sort(key=lambda item: item["sortOrder"] or 0)
        matched = [(item, by_id.get(item["medicineId"])
                    or rules.match_medicine(item["medication"], item["dosage"], medicines))
                   for item in items]
        dispensed = fulfilment._dispensed(conn, tenant, consultation)
        returned = fulfilment._returned(conn, tenant, consultation)
        quantities, fresh = fulfilment._quantities(
            conn, tenant, [(i, m) for i, m in matched if m], dispensed)
        today = datetime.now().date().isoformat()
        lines = [fulfilment._line(item, medicine, quantities.get(item["id"]), dispensed,
                                  returned, True, today) for item, medicine in matched]
    fulfilment._store(engine, fresh)
    return any(line["pendingQty"] > 0 for line in lines)


def confirm(engine: Engine, token) -> dict:
    """The patient tapped the link: says as little as possible back."""
    with engine.begin() as conn:
        row = _find_link(conn, token)
        name = row["medicineName"]
        if row["confirmedAt"]:
            return {"status": "already_confirmed", "medicineName": name,
                    "homeDeliveryAvailable": _offers_delivery(conn, row)}
        tenant, request_id, reused = str(row["tenantId"]), None, False
        if row["prescriptionId"]:
            # Asked already (portal or an earlier link): join that request.
            open_ = repo.find_open_request(conn, tenant, row["prescriptionId"])
            if open_:
                request_id, reused = str(open_["id"]), True
            else:
                try:
                    eligible = reorder_eligible(engine, tenant, row["prescriptionId"])
                except Exception:  # a failed check lets the request through
                    eligible = None
                if eligible is False:
                    return {"status": "review_needed", "medicineName": name}
                saved = repo.insert_request(conn, {
                    "tenantId": tenant, "patientId": row["patientId"],
                    "prescriptionId": row["prescriptionId"],
                    "appointmentId": row["consultationId"], "status": "Pending",
                    "note": f"Refill confirmed by the patient for {name}.",
                    "requestedAt": datetime.now()})
                request_id = str(saved["id"])
        repo.mark_confirmed(conn, row,
                            {"confirmedAt": datetime.now(), "reorderRequestId": request_id})
        offers = _offers_delivery(conn, row)
        patient = None if reused else repo.patient_name(conn, row["patientId"])
    if not reused:
        who = (patient["fullName"] or "").strip() if patient else ""
        tell_staff(
            engine, tenant, "staff_prescription_received", permission=DISPENSE_PERMISSION,
            title="Refill confirmed by patient",
            message=f"{who or 'A patient'} confirmed a refill of {name} from their reminder"
                    " link.",
            entity_type="prescription_reorder",
            entity_id=str(row["prescriptionId"] or row["id"]), action_label="Open Rx queue",
            action_url="/pharmacy/rx-queue", kind="info")
    return {"status": "confirmed", "medicineName": name, "homeDeliveryAvailable": offers}


def _last_ten(value) -> str:
    return re.sub(r"\D", "", str(value if value is not None else ""))[-10:]


def request_delivery(engine: Engine, token, body: dict) -> dict:
    """The patient proves the link is theirs with their registered mobile number."""
    with engine.begin() as conn:
        row = _find_link(conn, token)
        if not _offers_delivery(conn, row):
            raise bad_request("Home delivery is not available for this refill. Please collect"
                              " it from the pharmacy.")
        patient = repo.patient_phone(conn, row["patientId"])
        typed = _last_ten(body["mobile"])
        if (not patient or not patient["phone"] or len(typed) != 10
                or typed != _last_ten(patient["phone"])):
            raise bad_request("That is not the mobile number the clinic has for you. Use the"
                              " number your reminder was sent to, or ask the pharmacy.")
        updated = repo.request_delivery(conn, body["address"].strip(), typed,
                                        row["reorderRequestId"], row["tenantId"])
        if not updated:
            raise bad_request("The pharmacy has already handled this refill. Please call them"
                              " to arrange delivery.")
    return {"status": "delivery_requested", "medicineName": row["medicineName"]}
