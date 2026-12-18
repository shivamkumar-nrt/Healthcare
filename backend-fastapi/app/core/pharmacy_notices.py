"""The notices a pharmacy action sends once it has committed: the doctor's in-app notice, the
automatic invoice, "your order is ready", the recall notice and the call-list escalation.

Each one is best effort and never changes the answer of the action that raised it.
"""

import logging
from datetime import UTC, datetime
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.engine import Engine

from app.core import pharmacy_pos_price as price
from app.core import pharmacy_pos_view as view
from app.core.pharmacy_common import fetch_all, fetch_one, insert
from app.core.pharmacy_outbound import masked, send_single
from app.core.pharmacy_orders import tell_staff
from app.core.staff_notice import _reason_code

logger = logging.getLogger("klinivate")


def en_in(amount) -> str:
    """Number.toLocaleString('en-IN'): Indian grouping, up to three decimals."""
    shown = Decimal(repr(abs(float(amount)))).quantize(Decimal("0.001"), ROUND_HALF_UP)
    whole, _, cents = f"{shown}".partition(".")
    head, tail = whole[:-3], whole[-3:]
    groups = []
    while len(head) > 2:
        groups.insert(0, head[-2:])
        head = head[:-2]
    if head:
        groups.insert(0, head)
    text = ",".join([*groups, tail])
    cents = cents.rstrip("0")
    sign = "-" if float(amount) < 0 and (cents or whole.strip("0")) else ""
    return f"{sign}{text}.{cents}" if cents else f"{sign}{text}"


def summarise_qty_lines(lines: list) -> str:
    """"Paracetamol 500 × 20, Cetirizine × 10 and 3 more"."""
    by_name: dict = {}
    for name, qty in lines:
        qty = float(qty or 0)
        if qty <= 0:
            continue
        label = (name or "").strip() or "an item"
        by_name[label] = by_name.get(label, 0) + qty
    parts = [f"{name} × {int(qty) if qty == int(qty) else qty}"
             for name, qty in by_name.items()]
    if not parts:
        return "no items"
    if len(parts) <= 3:
        return ", ".join(parts)
    return f"{', '.join(parts[:3])} and {len(parts) - 3} more"


# ------------------------------------------------------------------ the doctor's side

def notify_prescription_dispensed(engine: Engine, user, consultation_id, lines: list) -> None:
    """The prescribing doctor hears their prescription was dispensed (after commit)."""
    try:
        with engine.connect() as conn:
            source = view.prescription_source(conn, user.tenant_id)
            found = fetch_one(
                conn, 'SELECT p.id, a."doctorId", a."prescriptionStatus" AS signed,'
                      ' pt."fullName" AS "patientName" FROM appointment_prescriptions p'
                      ' JOIN appointments a ON a.id = p."appointmentId" AND a."deletedAt" IS NULL'
                      ' LEFT JOIN patients pt ON pt.id = p."patientId" AND pt."deletedAt" IS NULL'
                      ' WHERE p."tenantId" = :t AND p."appointmentId" = :c'
                      ' AND p."deletedAt" IS NULL LIMIT 1',
                t=source["tenantId"], c=consultation_id)
            if not found or not found["doctorId"]:
                return
            ids = list(dict.fromkeys(str(line["medicineId"]) for line in lines))
            names = {str(r["id"]): r["name"] for r in fetch_all(
                conn, 'SELECT id, name FROM pharmacy_medicines WHERE "tenantId" = :t AND'
                      ' id = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
                t=user.tenant_id, ids=ids)} if ids else {}
        fully = found["signed"] == "dispensed"
        who = (found["patientName"] or "").strip() or "your patient"
        summary = summarise_qty_lines([(names.get(str(line["medicineId"])), line["qty"])
                                       for line in lines])
        tell_staff(
            engine, source["tenantId"], "staff_prescription_dispensed",
            user_ids=[str(found["doctorId"])], actor_user_id=user.id,
            title="Prescription dispensed" if fully else "Prescription partly dispensed",
            message=f"The pharmacy dispensed {summary} to {who}"
                    f"{'' if fully else '; some items are still pending'}.",
            entity_type="appointment_prescription", entity_id=str(found["id"]),
            action_label="Open consultation",
            action_url=f"/opd/consultations/{consultation_id}/view", kind="success")
    except Exception as error:
        logger.warning("Prescription %s: staff notice not sent: %s", consultation_id,
                       type(error).__name__)


def notify_pos_prescription_dispensed(engine: Engine, user, dispensed: dict | None) -> None:
    if not dispensed or not dispensed.get("consultationId") or not dispensed.get("lines"):
        return
    notify_prescription_dispensed(engine, user, dispensed["consultationId"], dispensed["lines"])


# ------------------------------------------------------------------ patient messages

def log_message(engine: Engine, tenant: str, event: str, channel: str, status: str, reason,
                *, template_key: str, entity_type: str, entity_id, branch_id=None,
                patient_id=None, user_id=None, phone=None, email=None) -> None:
    """The pharmacy_message_log row of one attempt (recordedAttempt of sendAndLogPharmacyMessage)."""
    try:
        with engine.begin() as conn:
            insert(conn, "pharmacy_message_log", {
                "tenantId": tenant, "branchId": branch_id, "eventId": event,
                "templateKey": template_key[:40], "channel": channel, "status": status,
                "reason": _reason_code(channel, reason),
                "recipientMasked": masked(channel, phone, email), "patientId": patient_id,
                "entityType": entity_type[:60],
                "entityId": str(entity_id)[:120] if entity_id else None,
                "triggeredBy": "user" if user_id else "scheduler", "staffUserId": user_id})
    except Exception as error:
        logger.warning("Could not record a message attempt (%s): %s", channel,
                       type(error).__name__)


def log_patient_message(engine: Engine, tenant: str, patient_id, channel: str, title: str,
                        body: str, template_key: str, staff_user_id=None) -> None:
    """logPatientMessage: one line on the patient's communication trail."""
    try:
        with engine.begin() as conn:
            insert(conn, "patient_communications", {
                "tenantId": tenant, "patientId": patient_id,
                "channel": "EMAIL" if channel == "email" else "WHATSAPP",
                "direction": "OUTBOUND", "purpose": "CLINICAL", "title": title, "body": body,
                "templateKey": template_key, "staffUserId": staff_user_id,
                "occurredAt": datetime.now(UTC)})
    except Exception as error:
        logger.warning("Could not log pharmacy message %r for patient %s: %s", template_key,
                       patient_id, type(error).__name__)


def deliver(engine: Engine, tenant: str, event: str, channel: str, address: str, title: str,
            message: str, *, template_key: str, log_type: str, log_id, patient_id=None,
            branch_id=None, user_id=None, **dispatch) -> str:
    """sendPharmacyMessage: the dispatcher's attempt, then the pharmacy_message_log row."""
    phone = address if channel == "whatsapp" else None
    email = address if channel == "email" else None
    status, reason = send_single(engine, tenant, event, channel, title, message, phone=phone,
                                 email=email, **dispatch)
    log_message(engine, tenant, event, channel, status, reason, template_key=template_key,
                entity_type=log_type, entity_id=log_id, branch_id=branch_id,
                patient_id=patient_id, user_id=user_id, phone=phone, email=email)
    return status


def plan_for(patient: dict | None, fallback_phone=None, is_patient: bool | None = None) -> tuple:
    """planInvoiceDispatch for a patient on record, or a walk-in reached by their mobile."""
    from app.modules.pharmacy_pos_invoice.service.pharmacy_pos_invoice_send_service import plan
    phone = patient["phone"] if patient and patient["phone"] is not None else fallback_phone
    return plan(bool(patient) if is_patient is None else is_patient, phone, patient and patient["email"],
                bool(patient and patient["whatsappConsent"]),
                patient and patient["preferredChannel"], None)


def escalate_to_call_list(engine: Engine, tenant: str, name, phone, category: str,
                          note: str) -> None:
    """escalateToCallList: never raises, an integration that is down must not stop the work."""
    try:
        from app.modules.settings.service import telecrm
        telecrm.push_pharmacy_follow_up(engine, tenant, "Patient" if name is None else name,
                                        phone, category, note)
    except Exception as error:
        logger.warning("Pharmacy follow-up could not be handed to the call list: %s",
                       type(error).__name__)


# ------------------------------------------------------------------ the automatic invoice

def auto_send_invoice(engine: Engine, user, sale_id) -> None:
    """autoSendInvoice: a patient's bill goes out after checkout; every failure is swallowed."""
    try:
        with engine.connect() as conn:
            sale = fetch_one(conn, 'SELECT * FROM pharmacy_pos_sales WHERE id = :i AND'
                                   ' "tenantId" = :t AND "deletedAt" IS NULL', i=sale_id,
                             t=user.tenant_id)
            if not sale:
                return
            patient = sale["patientId"] and fetch_one(
                conn, 'SELECT * FROM patients WHERE id = :i AND "deletedAt" IS NULL',
                i=sale["patientId"])
        is_patient = sale["customerType"] == "patient" and bool(patient)
        candidates, _ = plan_for(patient or None, sale["customerMobile"], is_patient)
        total = float(sale["totalAmount"] or 0)
        if not (is_patient and sale["invoiceNumber"] and total > 0 and candidates):
            return
        from app.modules.pharmacy_pos_invoice.service.pharmacy_pos_invoice_send_service import send
        send(engine, user, str(sale_id), None, None)
    except Exception as error:
        logger.warning("Automatic invoice dispatch failed for sale %s: %s", sale_id,
                       type(error).__name__)


# ------------------------------------------------------------------ order ready

def order_ready_message(patient: str, items: str, pharmacy: str, clinic: str, held_until: str,
                        amount_due, language) -> tuple[str, str]:
    """buildOrderReadyMessage."""
    owes = amount_due is not None and amount_due > 0
    if str(language or "en").strip().lower().startswith("hi"):
        return (f"आपका ऑर्डर तैयार है — {pharmacy}", "\n".join([
            f"नमस्ते {patient},", f"{items} {pharmacy} पर आपके लिए रख दी गई है।",
            f"कलेक्शन पर ₹{en_in(amount_due)} देने होंगे।" if owes
            else "भुगतान हो चुका है — बस लेने आ जाइए।",
            f"कृपया {held_until} तक ले जाएँ, उसके बाद यह वापस स्टॉक में चली जाएगी।",
            f"— {clinic}"]))
    return (f"Your order is ready — {pharmacy}", "\n".join([
        f"Hello {patient},", f"{items} is set aside for you at {pharmacy}.",
        f"₹{en_in(amount_due)} is payable on collection." if owes
        else "This is already paid for — just come and collect it.",
        f"Please collect by {held_until}; after that it goes back into stock.",
        f"— {clinic}"]))


def _iso_date(value) -> str:
    """toIsoDate of a Date: the UTC day."""
    return value.astimezone(UTC).date().isoformat() if isinstance(value, datetime) else str(value)


def send_order_ready_notice(engine: Engine, user, reservation: dict, items: list) -> None:
    """sendOrderReadyNotice: tell the patient their held order is waiting."""
    try:
        if not reservation.get("patientId"):
            return
        tenant = user.tenant_id
        with engine.connect() as conn:
            patient = fetch_one(conn, 'SELECT * FROM patients WHERE id = :i AND "deletedAt" IS NULL',
                                i=reservation["patientId"])
            if not patient:
                return
            pharmacy = reservation["pharmacyId"] and fetch_one(
                conn, 'SELECT name FROM pharmacy_locations WHERE id = :i AND "tenantId" = :t'
                      ' AND "deletedAt" IS NULL', i=reservation["pharmacyId"], t=tenant)
            profile = price.gst_profile(conn, tenant, reservation.get("branchId")) or {}
        name = pharmacy["name"] if pharmacy and pharmacy["name"] is not None else "the pharmacy"
        summary = (f"{items[0]['medicineName']} ({items[0]['qty']})" if len(items) == 1
                   else f"{len(items)} items")
        clinic = profile.get("tradeName")
        if clinic is None:
            clinic = profile.get("legalName")
        until = _iso_date(reservation["expiresAt"])
        due = None if reservation["paymentStatus"] == "paid" else float(
            reservation["totalAmount"] or 0)
        title, message = order_ready_message(
            patient["fullName"] if patient["fullName"] is not None else "there", summary, name,
            "the clinic" if clinic is None else clinic, until, due,
            patient["preferredLanguage"])
        delivered = False
        for channel, address in plan_for(patient)[0]:
            status = deliver(
                engine, tenant, "pharmacy_order_ready", channel, address, title, message,
                template_key="order_ready", log_type="pharmacy_stock_reservation",
                log_id=str(reservation["id"]), patient_id=patient["id"],
                branch_id=reservation.get("branchId"), user_id=reservation.get("createdBy"))
            if status == "SENT":
                delivered = True
                break
        if not delivered:
            escalate_to_call_list(
                engine, tenant, patient["fullName"], patient["phone"], "pharmacy_order_ready",
                f"{summary} is held at {name} until {until} and the patient could not be"
                " messaged.")
    except Exception as error:
        logger.warning("Could not tell the patient their order is ready (%s): %s",
                       reservation.get("code"), type(error).__name__)


# ------------------------------------------------------------------ recall

def recall_message(patient: str, medicine: str, batch: str, clinic: str, language) -> tuple:
    """buildRecallMessage."""
    if str(language or "en").strip().lower().startswith("hi"):
        return (f"ज़रूरी सूचना — {medicine}", "\n".join([
            f"नमस्ते {patient},",
            f"{medicine} (बैच {batch}) की एक खेप वापस ली जा रही है।",
            f"कृपया इसका इस्तेमाल अभी बंद कर दें और बदलवाने के लिए {clinic} आएँ या इसी नंबर पर"
            " जवाब दें।", "असुविधा के लिए खेद है।"]))
    return (f"Important — {medicine} recall", "\n".join([
        f"Hello {patient},", f"A batch of {medicine} (batch {batch}) is being recalled.",
        f"Please stop using it now and reply to this message, or come in to {clinic} for a"
        " replacement.", "We are sorry for the trouble."]))
