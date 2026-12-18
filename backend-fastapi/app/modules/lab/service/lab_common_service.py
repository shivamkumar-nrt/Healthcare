"""What the lab's routes share: reading an order back as NestJS shapes it, the
order's timeline and sample, its notices and its bill."""

from datetime import UTC, date, datetime

from sqlalchemy.engine import Connection, Engine

from app.core import clock
from app.common.guards.auth import User
from app.common.filters.errors import bad_request, not_found
from app.core.service_catalogue import plain_number
from app.modules.lab.repository import lab_repository as repo
from app.modules.lab.entity.lab_entity import (  # noqa: F401  (re-exported for the other lab services)
    AFTER_COLLECTION as _AFTER_COLLECTION, FINALISED, ORDERS_PERMISSION, RESULT_ENTRY_URL,
    RESULTS_PERMISSION)
from app.modules.notifications.service.notifications_notices_service import notify_staff
from app.modules.procedure_inventory.repository.procedure_inventory_common_repository import save as save_billed
from app.modules.procedure_workflow.service import procedure_workflow_billing_service as billing


def number(value):
    return plain_number(value)


def today() -> date:
    return datetime.now(UTC).date()


def age(born) -> int | None:
    if not born:
        return None
    now = datetime.now()
    return now.year - born.year - ((now.month, now.day) < (born.month, born.day))


def day(value) -> str | None:
    return None if value is None else str(value)


def tenant_url(url: str | None, tenant: str) -> str | None:
    """withTenantScope."""
    if not url or not url.startswith("/public/uploads/") or "tenantId=" in url:
        return url or None
    return f"{url}{'&' if '?' in url else '?'}tenantId={tenant}"


def save(conn: Connection, table: str, row: dict, changes: dict) -> dict:
    """TypeORM save: changed columns only. The lab's `updatedAt` never moves."""
    return repo.save(conn, table, row, changes)


def profile_name(row: dict | None) -> str:
    return f"{row['firstName']} {row['lastName']}".strip() if row else ""


def actor_name(conn: Connection, user_id) -> str:
    row = repo.profile_name_row(conn, user_id)
    return profile_name(row) if row else "System"


def order_row(conn: Connection, tenant: str, order_id: str, lock: bool = False) -> dict:
    row = repo.find_order_row(conn, tenant, order_id, lock)
    if not row:
        raise not_found("Lab order not found")
    return row


def _by(found: list[dict], key: str = "id") -> dict:
    return {r[key]: r for r in found}


def full_orders(conn: Connection, orders: list[dict], with_timeline: bool = True) -> list[dict]:
    """Each order with its patient, doctor, items (with test and results) and timeline.
    NestJS's lists and dashboard do not load the timeline."""
    if not orders:
        return []
    ids = [o["id"] for o in orders]
    patients = _by(repo.patients_by_ids(conn, [o["patientId"] for o in orders]))
    doctor_ids = [o["doctorId"] for o in orders]
    doctors = _by(repo.users_by_ids(conn, doctor_ids))
    profiles = _by(repo.profiles_by_user_ids(conn, doctor_ids), "userId")
    items = repo.items_by_orders(conn, ids)
    tests = _by(repo.tests_by_ids(conn, list({i["testId"] for i in items})))
    results: dict = {}
    for r in repo.results_by_items(conn, [i["id"] for i in items]):
        results.setdefault(r["orderItemId"], []).append(r)
    documents = _by(repo.documents_by_ids(
        conn, [i["externalDocumentId"] for i in items if i["externalDocumentId"]]))
    timeline: dict = {}
    for entry in repo.timeline_by_orders(conn, ids if with_timeline else []):
        timeline.setdefault(entry["orderId"], []).append(entry)
    for item in items:
        item["test"] = tests.get(item["testId"])
        item["results"] = results.get(item["id"], [])
        item["document"] = documents.get(item["externalDocumentId"])
    return [{
        **order, "patient": patients.get(order["patientId"]),
        "doctor": doctors.get(order["doctorId"]), "profile": profiles.get(order["doctorId"]),
        "items": [i for i in items if i["orderId"] == order["id"]],
        "timeline": timeline.get(order["id"], []),
    } for order in orders]


def find_order(conn: Connection, tenant: str, order_id: str) -> dict:
    return full_orders(conn, [order_row(conn, tenant, order_id)])[0]


def doctor_name(order: dict) -> str:
    doctor = order["doctor"]
    if not doctor:
        return ""
    return profile_name(order["profile"]) if order["profile"] else doctor["email"] or ""


def test_names(order: dict) -> list[str]:
    return [i["testName"] for i in order["items"]]


def response(order: dict) -> dict:
    patient = order["patient"] or {}
    return {
        "id": order["id"], "patientId": order["patientId"],
        "patientName": patient.get("fullName") or "",
        "patientAge": age(patient.get("dateOfBirth")),
        "patientGender": patient.get("gender"), "patientPhone": patient.get("phone"),
        "doctorId": order["doctorId"], "doctorName": doctor_name(order),
        "consultationId": order["consultationId"], "admissionId": order["admissionId"],
        "orderDate": day(order["orderDate"]),
        "sampleCollectedDate": day(order["sampleCollectedDate"]),
        "completedDate": day(order["completedDate"]),
        "deliveredDate": day(order["deliveredDate"]),
        "reportReadyAt": clock.iso(order["reportReadyAt"]),
        "reportSentAt": clock.iso(order["reportSentAt"]),
        "verifiedBy": order["verifiedBy"],
        "orderTimeline": [{
            **{k: e[k] for k in ("id", "eventType", "status", "channel", "recipientType",
                                 "detail", "performedBy")},
            "timestamp": clock.iso(e["timestamp"]),
        } for e in order["timeline"]],
        "status": order["status"], "priority": order["priority"],
        "tests": [{
            "testId": i["testId"], "testName": i["testName"], "shortName": i["shortName"],
            "price": number(i["price"]), "status": i["status"],
            "verifiedAt": clock.iso(i["verifiedAt"]),
            "source": i["source"] or "IN_HOUSE", "externalLabName": i["externalLabName"],
            "externalReportDate": day(i["externalReportDate"]),
            "externalDocumentId": i["externalDocumentId"],
            "externalReportUrl": tenant_url(
                (i["document"] or {}).get("storagePath"), order["tenantId"]),
            "results": [{k: r[k] for k in ("paramName", "value", "unit", "refRange", "flag")}
                        for r in i["results"]],
        } for i in order["items"]],
        "sampleId": order["sampleId"], "collectedBy": order["collectedBy"],
        "subtotal": number(order["subtotal"]), "discount": number(order["discount"]),
        "totalAmount": number(order["totalAmount"]), "paymentStatus": order["paymentStatus"],
        "notes": order["notes"] or "", "clinicalNotes": order["clinicalNotes"] or "",
        "labObservations": order["labObservations"] or "",
        "reportFileUrl": order["reportFileUrl"], "reportFileName": order["reportFileName"],
        "reportUploadedAt": clock.iso(order["reportUploadedAt"]),
        "reportAcknowledgedAt": clock.iso(order["reportAcknowledgedAt"]),
        "reportAcknowledgedByName": order["reportAcknowledgedByName"],
    }


def get_order(engine: Engine, tenant: str, order_id: str) -> dict:
    with engine.connect() as conn:
        return response(find_order(conn, tenant, order_id))


def timeline(conn: Connection, order_id: str, event: str, *, status=None, recipient=None,
             detail=None, by=None) -> None:
    repo.insert(conn, "lab_order_timeline", {
        "orderId": order_id, "eventType": event, "status": status, "recipientType": recipient,
        "detail": detail, "performedBy": by, "timestamp": clock.now_local()})


def describe(order_id: str, patient_name: str | None, names: list) -> str:
    detail = " — ".join(part for part in ((patient_name or "").strip(),
                                          ", ".join(n for n in names if n)) if part)
    return f"lab order {order_id} ({detail})" if detail else f"lab order {order_id}"


def describe_order(order: dict, names: list | None = None) -> str:
    return describe(order["id"], (order["patient"] or {}).get("fullName"),
                    test_names(order) if names is None else names)


def notify_step(engine: Engine, user: User, event: str, order_id: str, *, title: str,
                message: str, user_ids: list | None = None, permission: str | None = None,
                branch_id=None, url: str | None = None, label: str = "Open lab order",
                kind: str = "info") -> None:
    notify_staff(engine, user.tenant_id, event, title=title, message=message,
                 entity_type="lab_order", entity_id=order_id, user_ids=user_ids,
                 permission_slugs=[permission] if permission else None, branch_id=branch_id,
                 actor_id=user.id, action_label=label,
                 action_url=url or f"/lab/orders/{order_id}", kind=kind)


def notify_doctor(engine: Engine, user: User, order: dict, title: str, message: str,
                  kind: str = "info") -> None:
    if order["doctorId"]:
        notify_step(engine, user, "staff_lab_report_ready", order["id"], title=title,
                    message=message, user_ids=[order["doctorId"]], kind=kind)


# -- samples --

def latest_sample(conn: Connection, tenant: str, order_id: str) -> dict | None:
    return repo.latest_sample(conn, tenant, order_id)


def apply_sample_status(conn: Connection, sample: dict, status: str, by: str,
                        notes: str | None = None, changes: dict | None = None) -> None:
    changes = dict(changes or {})
    if status in _AFTER_COLLECTION and not sample["collectionDate"]:
        raise bad_request(
            f"Record the collection of sample {sample['id']} before moving it to {status}.")
    changes["status"] = status
    if status == "Collected" and not sample["collectionDate"]:
        changes["collectionDate"] = clock.now_local()
    if status == "Rejected" and notes:
        changes["rejectionReason"] = notes
    save(conn, "lab_samples", sample, changes)
    repo.insert(conn, "lab_sample_timeline", {
        "sampleId": sample["id"], "status": status, "timestamp": clock.now_local(),
        "performedBy": by, "notes": notes})


def sample_status_for(order_status: str) -> str | None:
    return {"Sample Collected": "Collected", "Processing": "Processing", "Completed": "Completed",
            "Report Ready": "Report Ready", "Report Sent": "Report Sent",
            "Delivered": "Delivered", "Cancelled": "Rejected"}.get(order_status)


def sync_sample(conn: Connection, tenant: str, order_id: str, order_status: str, by: str,
                notes: str | None = None) -> None:
    status = sample_status_for(order_status)
    if not status:
        return
    sample = latest_sample(conn, tenant, order_id)
    if sample and sample["collectionDate"] and sample["status"] != status:
        apply_sample_status(conn, sample, status, by, notes)


# -- billing --

def sync_invoice(engine: Engine, user: User, order: dict) -> None:
    """syncOrderInvoice. `order` is the response shape."""
    if order["admissionId"]:  # an in-patient's test is on the admission's bill
        return
    billed = [t for t in order["tests"] if t["source"] != "EXTERNAL"]
    with engine.connect() as conn:
        taxes = _by(repo.test_taxes(conn, user.tenant_id, [t["testId"] for t in billed]))
    lines = []
    for test in billed:
        tax = taxes.get(test["testId"]) or {}
        gst = tax.get("gstPercent")
        lines.append({
            "description": test["testName"], "qty": 1, "rate": test["price"],
            "amount": test["price"], "serviceType": "other", "taxRateId": tax.get("taxRateId"),
            "gstPercent": "0.00" if gst is None else f"{gst:.2f}",
            "taxTreatment": tax.get("taxTreatment") or "exempt"})
    if not any(line["amount"] > 0 for line in lines):
        _clear_invoice(engine, user, order["id"])
        return
    paid = order["paymentStatus"] == "Paid"
    billing.sync_service_charge(engine, {
        "tenantId": user.tenant_id, "patientId": order["patientId"],
        "appointmentId": order["consultationId"], "actorUserId": user.id,
        "sourceType": "lab_order", "sourceId": order["id"], "sourceLabel": "Lab Order",
        "serviceDate": order["orderDate"], "paymentState": "paid" if paid else "pending",
        "paymentMethod": "Cash" if paid else None, "lines": lines})


def _clear_invoice(engine: Engine, user: User, order_id: str) -> None:
    """clearServiceChargeInvoice: take the order's lines off its own unpaid bill."""
    with engine.begin() as conn:
        invoice = repo.find_order_invoice(conn, user.tenant_id, order_id)
        if not invoice or invoice["status"] == "cancelled" or float(invoice["amountPaid"]) > 0:
            return
        items = repo.invoice_items(conn, user.tenant_id, invoice["id"])
        removed = [i for i in items
                   if i["description"].startswith(f"Lab Order ({order_id}) - ")]
        if not removed:
            return
        repo.delete_invoice_items(conn, [i["id"] for i in removed])
        retained = [i for i in items if i not in removed]
        subtotal = billing.to_fixed(sum(float(i["amount"]) for i in retained))
        discount = billing.to_fixed(min(max(0.0, float(invoice["discount"] or 0)), subtotal))
        total = billing.to_fixed(subtotal - discount)
        save_billed(conn, "patient_invoices", invoice, {
            "subtotal": billing.money(subtotal), "discount": billing.money(discount),
            "total": billing.money(total), "amountDue": billing.money(total),
            "status": "cancelled" if not retained else "paid" if total <= 0 else "pending",
            "updatedByUserId": user.id})
