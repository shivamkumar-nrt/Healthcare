"""Taking deliveries in: against a purchase order, and with no order behind it."""

from datetime import datetime, timedelta

from fastapi import Request

from app.common.guards.auth import User
from app.common.filters.errors import bad_request, not_found
from app.core.jsnum import local_iso
from app.core.pharmacy_common import journal, next_code
from app.core.pharmacy_orders import (
    active_supplier,
    assert_charged_rate,
    plural,
    tell_staff,
    today,
    units_per_pack,
)
from app.core.pharmacy_stock import (
    get_or_create_batch,
    pos_settings,
    receive_into_batch,
    receiving_location,
    write_tx,
)
from app.core.pharmacy_values import day, round2
from app.modules.pharmacy_orders_purchase.repository import pharmacy_orders_purchase_receiving_repository as repo
from app.modules.pharmacy_orders_purchase.service import pharmacy_orders_purchase_service as service
from app.modules.pharmacy_orders_purchase.service import pharmacy_orders_purchase_billing_service as billing
from app.modules.pharmacy_orders_purchase.entity.pharmacy_orders_purchase_entity import URL


def _js(value) -> str:
    n = float(value)
    return str(int(n)) if n.is_integer() else repr(n)


def _unit_cost(charged: int, free: int, price: float) -> float:
    """effectiveUnitCost of pharmacy.landed-cost.ts."""
    if charged <= 0:
        return price
    if price <= 0:
        return 0
    return price if free <= 0 else (charged * price) / (charged + free)


def _adopt_prices(conn, medicine: dict, batch: dict) -> None:
    patch = {}
    for key in ("mrp", "purchasePrice", "sellingPrice"):
        value = float(batch[key] or 0)
        if value > 0 and value != float(medicine[key] or 0):
            patch[key] = value
    if patch:
        repo.update_medicine(conn, medicine, patch)


def _iso_day(value) -> str | None:
    if isinstance(value, datetime):
        return local_iso(value)[:10]
    return str(value)[:10] if value else None


def _receipt_checks(conn, tenant: str, order: dict, items: list, dto: dict) -> list[str]:
    """checkReceipt: blocks by raising, returns the warnings."""
    settings = repo.pos_settings_row(conn, tenant) or {}
    supplier = repo.find_supplier(conn, tenant, order["supplierId"]) or {}
    by_id = {str(i["id"]): i for i in items}
    packs = {str(m["id"]): units_per_pack(m) for m in repo.pack_rows(
        conn, tenant, [str(i["medicineId"]) for i in items])}
    now = today()
    near = settings.get("nearExpiryDaysMedicine")
    near = int(90 if near is None else near)
    horizon = (day(now) + timedelta(days=near)).isoformat()
    blocking, warnings = [], []
    for receipt in dto.get("items") or []:
        ordered = by_id.get(receipt["itemId"])
        name = ordered["medicineName"] if ordered else "Unknown item"
        batch = (receipt.get("batchNo") or "").strip() or None
        expiry = receipt.get("expiryDate")
        rate = receipt.get("unitPrice")
        price = float(rate if rate is not None else (ordered["unitPrice"] if ordered else 0) or 0)
        was = float(ordered["unitPrice"]) if ordered else None
        mrp = receipt.get("mrp")
        if mrp is not None:
            mrp = round2(float(mrp) * packs.get(str(ordered["medicineId"]) if ordered else "", 1))
        label = f"{name}{f' batch {batch}' if batch else ''}"
        if expiry:
            if expiry < now:
                blocking.append(f"{label} expired on {expiry}. It cannot be taken into sellable"
                                " stock.")
            elif expiry <= horizon:
                warnings.append(f"{label} expires {expiry}, inside the {near}-day near-expiry"
                                " window. Accept only if it was bought short-dated.")
        if mrp is not None and 0 < mrp < price:
            blocking.append(f"{name} has an MRP of {_js(mrp)} against a purchase rate of"
                            f" {_js(price)}. One of the two is wrong.")
        if was is not None and was > 0 and price > 0:
            rise = ((price - was) / was) * 100
            if rise > 2:
                warnings.append(f"{name} is billed at {_js(price)} against {_js(was)} on the order"
                                f" — {rise:.1f}% higher.")
    who = supplier.get("name") or "this supplier"
    if not any((supplier.get(k) or "").strip() for k in (
            "drugLicense", "drugLicense20", "drugLicense20B", "drugLicense21", "drugLicense21B")):
        warnings.append(f"No drug licence number is recorded for {who}. Purchases must be from a"
                        " licensed dealer, and the number belongs on the record before an"
                        " inspection asks for it.")
    until = _iso_day(supplier.get("drugLicenseValidUpto"))
    if until:
        if until < now:
            warnings.append(f"The drug licence on record for {who} lapsed on {until}. Purchases"
                            " must be from a licensed dealer — confirm the renewal and update the"
                            " record, or stop buying from them.")
        elif until <= (day(now) + timedelta(days=30)).isoformat():
            warnings.append(f"The drug licence on record for {who} expires on {until}. Ask for the"
                            " renewed licence now, while it is a phone call rather than a delivery"
                            " you cannot accept.")
    if blocking:
        raise bad_request(" ".join(blocking))
    return warnings


def _receiving_batch(conn, tenant: str, medicine: dict, receipt: dict, defaults: dict,
                     warnings: list) -> dict:
    batch_no = receipt.get("batchNo")
    if (batch_no or "").strip():
        if not receipt.get("expiryDate"):
            raise bad_request(f"Expiry date is required when receiving batch {batch_no} of"
                              f" {medicine['name']}.")
        return get_or_create_batch(conn, tenant, medicine, {
            "batchNo": batch_no, "expiryDate": receipt["expiryDate"],
            "mfgDate": receipt.get("mfgDate"), "mrp": receipt.get("mrp"),
            "sellingPrice": receipt.get("sellingPrice"), "receivedAt": datetime.now(),
            **defaults}, warnings)
    active = repo.active_batches(conn, tenant, medicine["id"])
    if len(active) == 1:
        return active[0]
    raise bad_request(
        f"{medicine['name']} has no batches. Enter batch number, expiry and MRP to receive it."
        if not active else
        f"{medicine['name']} holds {len(active)} batches. Enter the batch number being received.")


def _line(tenant: str, medicine: dict, name: str, batch: dict, charged: int, free: int,
          price, amount, mrp) -> dict:
    return {"tenantId": tenant, "medicineId": medicine["id"], "medicineName": name,
            "batchId": batch["id"], "batchNo": batch["batchNo"],
            "expiryDate": _iso_day(batch["expiryDate"]), "chargedQty": charged, "freeQty": free,
            "unitPrice": price, "amount": amount, "mrp": mrp}


def receive_order(engine, request: Request, user: User, order_id, dto: dict) -> dict:
    tenant = user.tenant_id
    with write_tx(engine) as conn:
        order = service.find_order(conn, tenant, order_id, lock=True)
        if order["status"] == "Cancelled":
            raise bad_request("Cancelled purchase order cannot be received.")
        items = service.items_of(conn, tenant, order["id"])
        findings = _receipt_checks(conn, tenant, order, items, dto)
        if order["status"] == "Received":
            raise bad_request("Purchase order is already fully received.")
        wanted = {i["itemId"]: i for i in dto["items"]}
        if not wanted:
            raise bad_request("At least one item receipt entry is required.")
        medicines = {str(m["id"]): m for m in repo.medicines_by_ids(
            conn, tenant, [str(i["medicineId"]) for i in items])}
        lines, batch_warnings, from_bill = [], [], False
        multi = pos_settings(conn, tenant)["enableMultiplePharmacies"]
        location = receiving_location(conn, user, dto.get("warehouseId"), dto.get("pharmacyId")) \
            if multi else None
        for item in items:
            receipt = wanted.get(str(item["id"]))
            if not receipt:
                continue
            charged = int(receipt["receivedQty"])
            if charged > item["qty"] - item["receivedQty"]:
                raise bad_request("Received quantity cannot exceed pending quantity for"
                                  f" {item['medicineName']}.")
            medicine = medicines.get(str(item["medicineId"]))
            if not medicine:
                raise bad_request(f"Medicine {item['medicineName']} not found for stock receiving.")
            free = max(0, int(receipt.get("freeQty") or 0))
            pack = units_per_pack(medicine)
            loose = (charged + free) * pack
            price = receipt.get("unitPrice")
            price = float(item["unitPrice"] if price is None else price)
            assert_charged_rate(item["medicineName"], charged, price)
            loose_price = _unit_cost(charged, free, price) / pack
            batch = _receiving_batch(conn, tenant, medicine, receipt, {
                "supplierId": order["supplierId"],
                "supplierInvoiceNo": dto.get("supplierInvoiceNo"),
                "purchasePrice": loose_price}, batch_warnings)
            lines.append(_line(tenant, medicine, item["medicineName"], batch, charged, free,
                               price, round2(charged * price), receipt.get("mrp")))
            values = {"receivedQty": item["receivedQty"] + charged,
                      "receivedFreeQty": int(item["receivedFreeQty"] or 0) + free,
                      "batchId": batch["id"]}
            # An order line keeps its agreed rate; one ordered at 0 takes the bill's.
            if not float(item["unitPrice"]) > 0 and price > 0:
                values |= {"unitPrice": price, "amount": round2(float(item["qty"]) * price)}
                from_bill = True
            repo.update_item(conn, item, values)
            notes = dto.get("notes")
            if notes is None:
                notes = (f"Received {charged}{f' +{free} free' if free else ''} "
                         f"{plural(medicine['purchaseUnitLabel'], charged)} ({loose} "
                         f"{plural(medicine['salesUnitLabel'], loose)}) into batch"
                         f" {batch['batchNo']}")
            receive_into_batch(conn, user, medicine, batch, loose, {
                "referenceType": "Purchase Order", "referenceId": order["id"],
                "referenceCode": order["code"], "reason": "Purchase order receiving",
                "notes": notes, "unitPrice": loose_price, "location": location})
            _adopt_prices(conn, medicine, batch)

        values = {"receivedBy": user.id, "receivedDate": dto.get("receivedDate") or today()}
        if from_bill:
            values |= {k: round2(v) for k, v in service.totals(items).items()}
        if all(i["receivedQty"] >= i["qty"] for i in items):
            values["status"] = "Received"
        elif any(i["receivedQty"] > 0 for i in items):
            values["status"] = "Partially Received"
        repo.update_order(conn, order, values)
        if lines:
            notes = [(dto.get("notes") or "").strip(), *(f"⚠ {m}" for m in findings),
                     *(f"⚠ {w}" for w in batch_warnings)]
            receipt = billing.write_receipt(
                conn, request, user, location=location, order_id=order["id"],
                supplier_id=order["supplierId"], receipt_date=str(values["receivedDate"])[:10],
                invoice_no=dto.get("supplierInvoiceNo"),
                invoice_date=dto.get("supplierInvoiceDate"),
                notes="\n".join(n for n in notes if n) or None, lines=lines)
            billing.bill_receipt(conn, request, user, receipt["id"])
        response = {**service.one(conn, tenant, order["id"]), "batchWarnings": batch_warnings}

    partial = response["status"] != "Received"
    tell_staff(
        engine, tenant, "staff_purchase_order", user_ids=[order["createdBy"]],
        actor_user_id=user.id,
        title="Purchase order partly received" if partial else "Purchase order received",
        message=f"{order['code']} from {response['supplierName'] or 'the supplier'} was "
                f"{'partly received — some items are still due' if partial else 'received in full'}.",
        entity_type="pharmacy_purchase_order", entity_id=str(order["id"]),
        action_label="Open order", action_url=URL, kind="success")
    return response


def receive_direct(conn, request: Request, user: User, dto: dict) -> dict:
    """receiveDirectStock, inside a `write_tx`."""
    tenant = user.tenant_id
    if not dto.get("items"):
        raise bad_request("A receipt needs at least one line.")
    supplier_id = dto.get("supplierId")
    if supplier_id:
        active_supplier(conn, tenant, supplier_id)
    multi = pos_settings(conn, tenant)["enableMultiplePharmacies"]
    location = receiving_location(conn, user, dto.get("warehouseId"), dto.get("pharmacyId")) \
        if multi else None
    received_on = dto.get("receivedDate") or today()
    reference = next_code(conn, tenant, "STK")
    invoice = dto.get("supplierInvoiceNo")
    received, lines, batch_warnings = [], [], []
    for line in dto["items"]:
        medicine = repo.find_medicine(conn, tenant, line["medicineId"])
        if not medicine:
            raise not_found("Medicine not found")
        charged = int(line["qty"])
        free = max(0, int(line.get("freeQty") or 0))
        if charged < 0 or charged + free <= 0:
            raise bad_request(f"Quantity for {medicine['name']} must be greater than zero.")
        price = float(line["unitPrice"])
        assert_charged_rate(medicine["name"], charged, price)
        amount = line.get("amount")
        if amount is not None and abs(float(amount) - charged * price) \
                > max(0.01, charged * 0.005) + 1e-9:
            raise bad_request(f"Amount for {medicine['name']} ({float(amount):.2f}) does not match"
                              f" {charged} x {price:.2f}.")
        pack = units_per_pack(medicine)
        batch = get_or_create_batch(conn, tenant, medicine, {
            "batchNo": line["batchNo"], "expiryDate": line["expiryDate"],
            "mfgDate": line.get("mfgDate"), "mrp": line.get("mrp"),
            "purchasePrice": _unit_cost(charged, free, price) / pack,
            "sellingPrice": line.get("sellingPrice"), "supplierId": supplier_id,
            "supplierInvoiceNo": invoice, "receivedAt": datetime.now()}, batch_warnings)
        loose = (charged + free) * pack
        notes = dto.get("notes")
        if notes is None:
            notes = (f"Received {charged}{f' +{free} free' if free else ''} into batch"
                     f" {batch['batchNo']}" + (f" against invoice {invoice}" if invoice else ""))
        receive_into_batch(conn, user, medicine, batch, loose, {
            "referenceType": "Manual", "referenceId": batch["id"], "referenceCode": reference,
            "reason": "Direct goods receipt (no purchase order)", "notes": notes,
            "unitPrice": price / pack, "location": location})
        _adopt_prices(conn, medicine, batch)
        received.append({"medicineId": str(medicine["id"]), "batchNo": batch["batchNo"],
                         "qty": loose})
        gst = medicine["gstPercent"]
        gst = None if gst is None else float(gst)
        booked = round2(float(amount) if amount is not None else round2(charged * price))
        lines.append({
            **_line(tenant, medicine, medicine["name"], batch, charged, free, price, booked,
                    line.get("mrp")),
            "billRate": line.get("billRate"), "discountPercent": line.get("discountPercent"),
            "schemePercent": line.get("schemePercent"), "gstPercent": gst,
            "gstAmount": None if gst is None else round2((booked * gst) / 100)})
    receipt = None
    if supplier_id:
        notes = [(dto.get("notes") or "").strip(), *(f"⚠ {w}" for w in batch_warnings)]
        receipt = billing.write_receipt(
            conn, request, user, location=location, order_id=None, supplier_id=supplier_id,
            receipt_date=received_on[:10], invoice_no=invoice,
            invoice_date=dto.get("supplierInvoiceDate"),
            notes="\n".join(n for n in notes if n) or None, lines=lines,
            cash_discount=dto.get("cashDiscountPercent"))
        billing.bill_receipt(conn, request, user, receipt["id"])
    code = receipt["code"] if receipt else None
    journal(conn, request, user, "CREATE", "pharmacy_direct_receipt", reference, None,
            {"reference": reference, "receivedDate": received_on, "lines": len(received),
             "goodsReceiptCode": code})
    return {"reference": reference, "receivedDate": received_on, "lines": received,
            "goodsReceiptId": str(receipt["id"]) if receipt else None,
            "goodsReceiptCode": code, "batchWarnings": batch_warnings}
