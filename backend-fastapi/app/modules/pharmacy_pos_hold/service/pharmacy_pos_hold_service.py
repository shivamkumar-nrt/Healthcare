"""TenantPharmacyService: holding stock for a phone order and collecting the hold as a bill."""

from datetime import datetime, timedelta

from fastapi import Request
from sqlalchemy.engine import Connection

from app.core import pharmacy_allocate as allocate
from app.core import pharmacy_pos_price as price
from app.core import pharmacy_pos_rules as rules
from app.common.guards.auth import User
from app.common.filters.errors import bad_request
from app.core import pharmacy_notices as notices
from app.core.pharmacy_common import entity, journal, next_code, num
from app.core.pharmacy_stock import write_tx
from app.core.pharmacy_values import round2
from app.modules.pharmacy_core_reservations.service import pharmacy_core_reservations_service as held
from app.modules.pharmacy_pos_hold.repository import pharmacy_pos_hold_repository as repo
from app.modules.pharmacy_pos_hold.entity.pharmacy_pos_hold_entity import DEFAULT_HOURS
from app.modules.pharmacy_pos_billing.service import pharmacy_pos_billing_service as billing


def create(conn: Connection, request: Request, user: User, body: dict) -> dict:
    """createStockReservation."""
    tenant, items = user.tenant_id, body["items"]
    if not items:
        raise bad_request("A reservation needs at least one item.")
    name = (body.get("customerName") or "").strip()
    if not body.get("patientId") and not name:
        raise bad_request("A reservation needs a patient or a name to hold the stock under.")
    medicines = price.medicines(conn, tenant, items)
    location = rules.stock_location(conn, tenant, body.get("pharmacyId"))
    hours = min(max(body.get("holdForHours") if body.get("holdForHours") is not None
                    else DEFAULT_HOURS, 1), 24 * 30)
    expires = datetime.now() + timedelta(hours=hours)
    lines = []
    for item in items:
        medicine = medicines[str(item["medicineId"]).lower()]
        for taken in allocate.resolve(conn, tenant, medicine, item, location)["allocations"]:
            lines.append((medicine, taken))
    context = price.tax_context(conn, tenant, medicines, body.get("branchId"), None)
    quote = price.totals(medicines, [{"medicineId": m["id"], "qty": t["qty"]} for m, t in lines],
                         0, context)
    line_totals = {int(x["lineId"]): x["lineTotal"] for x in quote["gst"]["lines"]}
    code = next_code(conn, tenant, "RSV")
    patient = None
    if body.get("patientId"):
        if not repo.patient_link(conn, tenant, body["patientId"]):
            raise bad_request("Patient must belong to tenant scope.")
        patient = repo.patient_contact(conn, body["patientId"])
    reservation = repo.insert_reservation(conn, {
        "tenantId": tenant, "code": code, "branchId": body.get("branchId"),
        "pharmacyId": body.get("pharmacyId"), "patientId": body.get("patientId"),
        "customerName": name or (patient or {}).get("fullName") or None,
        "customerMobile": (body.get("customerMobile") or "").strip()
        or (patient or {}).get("phone") or None,
        "reorderRequestId": body.get("reorderRequestId"), "status": "Held", "expiresAt": expires,
        "totalAmount": quote["totalAmount"], "paymentStatus": "not_requested",
        "notes": (body.get("notes") or "").strip() or None, "createdBy": user.id})
    rows = [repo.insert_item(conn, {
        "tenantId": tenant, "reservationId": reservation["id"], "medicineId": medicine["id"],
        "medicineCode": medicine["code"], "medicineName": medicine["name"],
        "batchId": taken["batchId"], "batchNo": taken["batchNo"],
        "expiryDate": taken["expiryDate"], "qty": taken["qty"],
        "unitPrice": num(medicine.get("sellingPrice")),
        "amount": round2(line_totals.get(index, 0))})
        for index, (medicine, taken) in enumerate(lines)]
    journal(conn, request, user, "CREATE", "pharmacy_stock_reservation", reservation["id"], None,
            entity(reservation))
    return {**entity(reservation), "items": [entity(r) for r in rows],
            "row": reservation}


def _paid_link_amount(conn: Connection, tenant: str, reservation_id) -> float | None:
    link = repo.paid_link(conn, tenant, reservation_id)
    if not link:
        return None
    return round2(num(link["amountPaid"] if link["amountPaid"] is not None else link["amount"]))


def collect(conn: Connection, request: Request, user: User, reservation_id: str,
            body: dict) -> dict:
    """collectStockReservation: release the hold and raise the sale in one transaction."""
    tenant = user.tenant_id
    row, _ = held._load(conn, request, user, reservation_id)
    if row["status"] not in held.HOLDING:
        raise bad_request(f"This reservation is {row['status'].lower()} and cannot be collected.")
    items = held._items(conn, row["id"])
    if not items:
        raise bad_request("This reservation holds nothing.")
    row = held.update(conn, held.TABLE, row, {"status": "Collected", "releasedAt": datetime.now()})
    prices = {str(i["medicineId"]).lower(): num(i["unitPrice"]) for i in items}
    by_link = row["paymentStatus"] == "paid"
    delivery = held._delivery_charge(conn, tenant, row["id"])
    prepaid = None
    if by_link:
        prepaid = _paid_link_amount(conn, tenant, row["id"])
        if prepaid is None:
            prepaid = round2(num(row["totalAmount"]) + max(0, delivery))
    sale_body = {
        **body, "branchId": body.get("branchId") or row["branchId"],
        "pharmacyId": body.get("pharmacyId") or row["pharmacyId"],
        "customerType": "patient" if row["patientId"] else "walkin",
        "patientId": row["patientId"], "customerName": row["customerName"],
        "customerMobile": row["customerMobile"],
        "paidAmount": None if by_link else body.get("paidAmount"),
        **({"paymentMethod": "Online", "payments": None} if by_link else {}),
        "deliveryCharge": delivery,
        "items": [{"medicineId": str(i["medicineId"]), "batchId": str(i["batchId"]),
                   "qty": int(num(i["qty"])), "fefoOverrideReason": "Reserved for collection",
                   "fefoOverrideNote": f"Collected against reservation {row['code']}."}
                  for i in items]}
    for key in ("branchId", "pharmacyId", "patientId"):
        if sale_body[key] is not None:
            sale_body[key] = str(sale_body[key])
    sale = billing.create_sale(conn, request, user, sale_body, prepaid, prices, False)
    held.update(conn, held.TABLE, row, {"saleId": sale["id"]})
    if not by_link:
        held._close_links(conn, user, row["id"])
    return sale


def create_reservation(request: Request, user: User, body: dict) -> dict:
    engine = request.app.state.engine
    with write_tx(engine) as conn:
        reservation = create(conn, request, user, body)
    # Sent once the hold is written, and never able to fail it.
    notices.send_order_ready_notice(engine, user, reservation["row"], reservation["items"])
    return {k: v for k, v in reservation.items() if k != "row"}


def collect_reservation(request: Request, user: User, reservation_id: str, body: dict) -> dict:
    engine = request.app.state.engine
    with write_tx(engine) as conn:
        collected = collect(conn, request, user, reservation_id, body)
    sale = collected["loaded"]
    notices.notify_pos_prescription_dispensed(engine, user, collected.get("dispensed"))
    patient = sale.get("patient")
    if isinstance(patient, dict):  # the password column is never selected
        sale = {**sale, "patient": {k: v for k, v in patient.items() if k != "password"}}
    return sale
