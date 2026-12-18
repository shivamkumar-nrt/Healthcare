"""sendSaleInvoice: pharmacy.dispatch.ts, then the send itself and its trail."""

import logging
import re
from datetime import UTC, datetime

from sqlalchemy.engine import Engine

from app.core.branches import assert_branch_allowed
from app.common.filters.errors import bad_request, not_found
from app.core.indian_money import indian
from app.core.pharmacy_outbound import send_and_log
from app.modules.pharmacy_pos_invoice.repository import pharmacy_pos_invoice_repository as repo
from app.modules.pharmacy_pos_invoice.entity.pharmacy_pos_invoice_entity import CHANNELS
from app.modules.pharmacy_pos_register.service import pharmacy_pos_register_service as register

logger = logging.getLogger("klinivate")


def plan(is_patient: bool, phone, email, consent: bool, preferred, requested):
    """planInvoiceDispatch: ([(channel, recipient)], [(channel, reason)])."""
    candidates, skipped = [], []
    for channel in CHANNELS:
        if requested is not None and channel not in requested:
            skipped.append((channel, "channel_not_requested"))
        elif channel == "whatsapp" and is_patient and not consent:
            skipped.append((channel, "no_consent"))
        else:
            address = phone if channel == "whatsapp" else email
            if isinstance(address, str) and address.strip():
                candidates.append((channel, address.strip()))
            else:
                skipped.append((channel, "missing_recipient"))
    favourite = str(preferred or "").strip().lower()
    if favourite in CHANNELS:
        candidates.sort(key=lambda c: c[0] != favourite)
    return candidates, skipped


def message(clinic: str, number: str, date: str, customer: str, items: int, total: float,
            language) -> tuple[str, str]:
    """buildInvoiceMessage (no download link is ever passed)."""
    amount = f"\u20b9{'-' if total < 0 else ''}{indian(total)}"
    if str(language or "en").strip().lower().startswith("hi"):
        lines = [f"नमस्ते {customer},", f"{clinic} से आपका फ़ार्मेसी बिल तैयार है।",
                 f"बिल संख्या: {number}", f"दिनांक: {date}",
                 f"कुल राशि: {amount} ({items} वस्तु)", "धन्यवाद।"]
        return f"फ़ार्मेसी बिल {number}", "\n".join(lines)
    lines = [f"Hello {customer},", f"Your pharmacy bill from {clinic} is ready.",
             f"Invoice: {number}", f"Date: {date}",
             f"Total: {amount} ({items} item{'' if items == 1 else 's'})", "Thank you."]
    return f"Pharmacy invoice {number}", "\n".join(lines)


def _log_communication(engine: Engine, user, sale: dict, patient: dict, title: str, sent) -> None:
    """logPatientMessage: best effort, never changes the answer."""
    try:
        channel = sent or "whatsapp"
        with engine.begin() as conn:
            repo.insert_communication(conn, {
                "tenantId": user.tenant_id, "patientId": patient["id"],
                "channel": "EMAIL" if channel == "email" else "WHATSAPP",
                "direction": "OUTBOUND", "purpose": "CLINICAL", "title": title,
                "body": (f"Pharmacy invoice sent for sale {sale['code']}." if sent else
                         f"Pharmacy invoice for sale {sale['code']} could not be sent."),
                "templateKey": "pharmacy_invoice_sent", "staffUserId": user.id,
                "occurredAt": datetime.now(UTC)})
    except Exception as error:
        logger.warning("Could not log pharmacy message for patient %s: %s", patient["id"],
                       type(error).__name__)


def send(engine: Engine, user, sale_id: str, channels, pdf: bytes | None) -> dict:
    with engine.connect() as conn:
        sale = repo.sale_for_send(conn, user.tenant_id, sale_id)
        if not sale:
            raise not_found("POS sale not found.")
        patient = sale["patientId"] and repo.patient_row(conn, sale["patientId"])
        if sale["branchId"]:
            assert_branch_allowed(conn, user, str(sale["branchId"]))
        if not sale["invoiceNumber"]:
            raise bad_request("This sale has no invoice number yet and cannot be sent.")
        invoice = register.invoice(conn, user, sale_id)
    patient = patient or None
    is_patient = sale["customerType"] == "patient" and patient is not None
    candidates, skipped = plan(
        is_patient, (patient["phone"] if patient and patient["phone"] is not None
                     else sale["customerMobile"]),
        patient and patient["email"], bool(patient and patient["whatsappConsent"]),
        patient and patient["preferredChannel"], channels)
    supplier = invoice["supplier"]
    clinic = supplier["tradeName"] if supplier["tradeName"] is not None else (
        supplier["legalName"] if supplier["legalName"] is not None else "Our pharmacy")
    reference = invoice["invoiceNumber"] or invoice["code"]
    title, body = message(
        clinic, reference, invoice["invoiceDate"] or datetime.now(UTC).date().isoformat(),
        invoice["buyer"]["name"], len(invoice["lines"]), invoice["totals"]["invoiceTotal"],
        patient["preferredLanguage"] if patient and patient["preferredLanguage"] is not None
        else "en")
    attempts = [{"channel": c, "status": "SKIPPED", "reason": r} for c, r in skipped]
    attachment = [(re.sub(r"[^A-Za-z0-9._-]+", "-", reference) + ".pdf", pdf, "application/pdf")] \
        if pdf else None
    for channel, address in candidates:
        status, reason = send_and_log(
            engine, user.tenant_id, "pharmacy_invoice_sent", channel, title, body,
            template_key="invoice", user_id=user.id, entity_type="pharmacy_pos_sale",
            entity_id=sale["id"], branch_id=sale["branchId"],
            patient_id=patient["id"] if is_patient else None, source="pharmacy",
            phone=address if channel == "whatsapp" else None,
            email=address if channel == "email" else None,
            attachments=attachment if channel == "email" else None)
        attempts.append({"channel": channel, "status": status, "reason": reason})
        if status == "SENT":
            break
    sent = next((a["channel"] for a in attempts if a["status"] == "SENT"), None)
    if is_patient:
        _log_communication(engine, user, sale, patient, title, sent)
    return {"saleId": str(sale["id"]), "invoiceNumber": reference, "sentChannel": sent,
            "attempts": attempts}
