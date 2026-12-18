"""Port of pharmacy.purchase-indent.service.ts and the pure rules it calls."""

import logging
import math
from datetime import UTC, date, datetime, timedelta

from app.common.filters.errors import ApiError, bad_request, not_found
from app.core.pharmacy_common import (entity, find, insert, journal, next_code, num,
                                      soft_delete, update)
from app.core.pharmacy_outbound import letterhead, send_and_log
from app.core.pharmacy_pdf import render_rfq
from app.core.pharmacy_values import round2
from app.core.staff_notify import notify_staff
from app.modules.pharmacy_purchase_indent.repository import pharmacy_purchase_indent_repository as repo
from app.modules.pharmacy_purchase_indent.entity.pharmacy_purchase_indent_entity import (INDENT, INDENTS, ITEMS, MAX_SUPPLIERS,
                                                         QUOTATION, QUOTE_ITEMS, QUOTES)

logger = logging.getLogger("klinivate")


def today() -> str:
    return (datetime.now(UTC) + timedelta(minutes=330)).date().isoformat()


def price(qty, free, rate, discount, gst) -> dict:
    qty, free = max(0, int(qty)), max(0, int(free))
    net = round2(max(0, rate) * (1 - min(100, max(0, discount)) / 100))
    amount = round2(qty * net)
    gst = max(0, gst)
    gst_amount = round2(amount * gst / 100)
    total = round2(amount + gst_amount)
    units = qty + free
    value = total / units if units > 0 else net * (1 + gst / 100)
    landed = math.floor((value + 2.220446049250313e-16) * 10000 + 0.5) / 10000
    return {"netRate": net, "amount": amount, "gstAmount": gst_amount, "total": total,
            "landedUnitCost": landed}


def price_line(line) -> dict:
    return price(line["qty"], line["freeQty"], num(line["rate"]), num(line["discountPercent"]),
                 num(line["gstPercent"]))


def offer(quotation, line) -> dict:
    return {"quotationItemId": str(line["id"]), "quotationId": str(quotation["id"]),
            "supplierId": str(quotation["supplierId"]), "status": quotation["status"],
            "available": line["available"], "qty": line["qty"],
            "landed": num(line["landedUnitCost"]), "days": quotation["deliveryDays"],
            "received": quotation["receivedAt"]}


def orderable(o) -> bool:
    return o["status"] == "Received" and o["available"] and o["qty"] > 0 and o["landed"] > 0


def lowest(offers) -> dict | None:
    found = sorted(filter(orderable, offers), key=lambda o: (
        o["landed"], float("inf") if o["days"] is None else o["days"],
        o["received"].timestamp() if o["received"] else float("inf")))
    return found[0] if found else None


def actions(status: str, ordered: int) -> dict:
    opened = status in ("Draft", "Sent", "Quoted")
    return {"editItems": status in ("Draft", "Sent"), "addSuppliers": opened,
            "recordQuotes": opened, "order": status == "Quoted", "directOrder": opened,
            "close": status in ("Sent", "Quoted"), "cancel": opened and ordered == 0}


# ------------------------------------------------------------------ reads

def list_indents(engine, user, query: dict, page_query: dict):
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_indents(conn, query, page_query, user.tenant_id)
        counts = counts_for(conn, user.tenant_id, [r["id"] for r in rows])
        data = [summary(dict(r), counts.get(str(r["id"]))) for r in rows]
    return data, meta, links


def list_quotations(engine, user, query: dict, page_query: dict):
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_quotations(conn, query, page_query, user.tenant_id)
        lines = repo.quotation_lines(conn, user.tenant_id, [str(r["id"]) for r in rows])
        data = [quotation_dto(
            {k: v for k, v in r.items() if k not in ("indent_code", "s_name", "s_phone",
                                                     "s_email")},
            {"name": r["s_name"], "phone": r["s_phone"], "email": r["s_email"]},
            r["indent_code"] or "", [x for x in lines if x["quotationId"] == r["id"]])
            for r in rows]
    return data, meta, links


def _rows(conn, table, tenant, column, value, order="") -> list:
    return repo.rows(conn, table, tenant, column, value, order)


def _by_ids(conn, table, tenant, ids) -> dict:
    return repo.by_ids(conn, table, tenant, ids)


def _sort_items(items) -> list:
    return sorted(items, key=lambda r: (r["createdAt"], r["medicineName"].lower()))


def quotation_dto(row, supplier, indent_code, lines) -> dict:
    amount = gst = quoted = 0
    for line in lines:
        if not line["available"]:
            continue
        quoted += 1
        priced = price_line(line)
        amount += priced["amount"]
        gst += priced["gstAmount"]
    seen, supplier = entity(row), supplier or {}
    return {"id": seen["id"], "code": row["code"], "indentId": seen["indentId"],
            "indentCode": indent_code, "supplierId": seen["supplierId"],
            "supplierName": supplier.get("name") or "", "supplierPhone": supplier.get("phone"),
            "supplierEmail": supplier.get("email"),
            **{k: seen[k] for k in ("status", "supplierRef", "quotedOn", "validUntil",
                                    "deliveryDays", "paymentTerms", "notes", "sentAt",
                                    "sentVia", "receivedAt", "updatedAt")},
            "quotedLines": quoted, "amount": round2(amount), "gstAmount": round2(gst),
            "total": round2(amount + gst)}


def summary(row, counts) -> dict:
    seen, counts = entity(row), counts or {}
    return {**{k: seen[k] for k in ("id", "code", "status", "source", "requiredBy", "notes",
                                    "closeReason", "createdAt", "sentAt", "closedAt",
                                    "updatedAt")},
            **{k: counts.get(k, 0) for k in ("itemCount", "orderedCount", "supplierCount",
                                             "quotedCount")},
            "purchaseOrderCodes": counts.get("purchaseOrderCodes", [])}


def counts_for(conn, tenant, ids) -> dict:
    return repo.counts_for(conn, tenant, ids)


def _indent(conn, tenant, indent_id, lock=False) -> dict:
    row = find(conn, INDENTS, tenant, indent_id, lock=lock)
    if not row:
        raise not_found("Purchase indent not found.")
    return row


def detail(conn, tenant, indent_id) -> dict:
    indent = _indent(conn, tenant, indent_id)
    items = _sort_items(_rows(conn, ITEMS, tenant, "indentId", indent_id))
    medicines = _by_ids(conn, "pharmacy_medicines", tenant, [i["medicineId"] for i in items])
    quotations = _rows(conn, QUOTES, tenant, "indentId", indent_id,
                       ' ORDER BY "createdAt", code')
    suppliers = _by_ids(conn, "pharmacy_suppliers", tenant,
                        [q["supplierId"] for q in quotations])
    lines = {q["id"]: _rows(conn, QUOTE_ITEMS, tenant, "quotationId", q["id"])
             for q in quotations}
    orders = _rows(conn, "pharmacy_purchase_orders", tenant, "purchaseIndentId", indent_id,
                   " ORDER BY code")
    order_suppliers = _by_ids(conn, "pharmacy_suppliers", tenant,
                              [o["supplierId"] for o in orders])
    codes = {str(o["id"]): o["code"] for o in orders}

    def item_dto(item):
        offers, ranked = [], []
        for quotation in quotations:
            line = next((x for x in lines[quotation["id"]]
                         if x["indentItemId"] == item["id"]), None)
            if not line or quotation["status"] != "Received":
                continue
            supplier = suppliers.get(str(quotation["supplierId"])) or {}
            offers.append({
                "quotationItemId": str(line["id"]), "quotationId": str(quotation["id"]),
                "supplierId": str(quotation["supplierId"]),
                "supplierName": supplier.get("name") or "", "available": line["available"],
                "qty": line["qty"], "freeQty": line["freeQty"],
                **{k: num(line[k]) for k in ("rate", "discountPercent", "gstPercent", "netRate",
                                             "landedUnitCost")},
                "total": price_line(line)["total"], "deliveryDays": quotation["deliveryDays"],
                "remarks": line["remarks"]})
            ranked.append(offer(quotation, line))
        best = lowest(ranked)
        medicine = medicines.get(str(item["medicineId"])) or {}
        seen = entity(item)
        return {"id": seen["id"], "medicineId": seen["medicineId"],
                "medicineName": item["medicineName"],
                "purchaseUnitLabel": medicine.get("purchaseUnitLabel") or None,
                "salesUnitLabel": medicine.get("salesUnitLabel") or None,
                "unitsPerPurchaseUnit": max(1, num(medicine.get("unitsPerPurchaseUnit")) or 1),
                **{k: seen[k] for k in ("qty", "notes", "awardedQuotationItemId", "awardReason",
                                        "purchaseOrderId")},
                "purchaseOrderCode": codes.get(seen["purchaseOrderId"]),
                "lowestQuotationItemId": best["quotationItemId"] if best else None,
                "offers": offers}

    ordered = sum(1 for i in items if i["purchaseOrderId"])
    counts = {"itemCount": len(items), "orderedCount": ordered,
              "supplierCount": len(quotations),
              "quotedCount": sum(1 for q in quotations if q["status"] == "Received"),
              "purchaseOrderCodes": [o["code"] for o in orders]}
    return {**summary(indent, counts), "actions": actions(indent["status"], ordered),
            "items": [item_dto(i) for i in items],
            "quotations": [quotation_dto(q, suppliers.get(str(q["supplierId"])), indent["code"],
                                         lines[q["id"]]) for q in quotations],
            "purchaseOrders": [{
                "id": str(o["id"]), "code": o["code"],
                "supplierName": (order_suppliers.get(str(o["supplierId"])) or {}).get("name") or "",
                "status": o["status"], "totalAmount": num(o["totalAmount"])} for o in orders]}


def _find_quotation(conn, tenant, indent_id, quotation_id) -> dict:
    row = repo.find_quotation(conn, tenant, indent_id, quotation_id)
    if not row:
        raise not_found("That supplier is not on this indent.")
    return row


def request_pdf(conn, tenant, indent_id, quotation_id) -> tuple[bytes, str]:
    indent = _indent(conn, tenant, indent_id)
    quotation = supplier = None
    if quotation_id:
        quotation = _find_quotation(conn, tenant, indent_id, quotation_id)
        supplier = find(conn, "pharmacy_suppliers", tenant, quotation["supplierId"])
    content = _render(conn, tenant, indent, quotation, supplier)
    return content, f"rfq-{(quotation or indent)['code']}.pdf"


def _render(conn, tenant, indent, quotation, supplier) -> bytes:
    head = letterhead(conn, tenant)
    items = _sort_items(_rows(conn, ITEMS, tenant, "indentId", indent["id"]))
    return render_rfq({
        "clinicName": head["clinicName"], "clinicAddress": head["address"], "gstin": head["gstin"],
        "drugLicenses": head["drugLicenses"], "reference": (quotation or indent)["code"],
        "indentCode": indent["code"], "issuedOn": today(), "requiredBy": indent["requiredBy"],
        "supplier": {"name": supplier["name"], "phone": supplier["phone"],
                     "email": supplier["email"]} if supplier else None,
        "items": [{"name": i["medicineName"], "qty": i["qty"], "notes": i["notes"]}
                  for i in items],
        "notes": indent["notes"]})


# ------------------------------------------------------------------ writes

def merge_lines(lines) -> list:
    merged: dict = {}
    for line in lines:
        existing = merged.get(line["medicineId"])
        if existing:
            existing["qty"] += line["qty"]
            existing["notes"] = existing.get("notes") or line.get("notes")
        else:
            merged[line["medicineId"]] = dict(line)
    return list(merged.values())


def _active(conn, table, tenant, ids) -> list:
    return repo.active(conn, table, tenant, ids)


def _medicines(conn, tenant, ids) -> dict:
    rows = _active(conn, "pharmacy_medicines", tenant, ids)
    if len(rows) != len(set(ids)):
        raise bad_request("One or more items are not active medicines of this pharmacy.")
    return {str(r["id"]): r for r in rows}


def _suppliers(conn, tenant, ids) -> list:
    rows = _active(conn, "pharmacy_suppliers", tenant, ids)
    if len(rows) != len(set(ids)):
        raise bad_request(
            "One or more suppliers are inactive or not suppliers of this pharmacy.")
    order = {v: i for i, v in enumerate(ids)}
    return sorted(rows, key=lambda r: order.get(str(r["id"]), 0))


def _save_items(conn, tenant, indent_id, lines, medicines) -> None:
    for line in lines:
        insert(conn, ITEMS, {
            "tenantId": tenant, "indentId": indent_id, "medicineId": line["medicineId"],
            "medicineName": medicines[line["medicineId"].lower()]["name"], "qty": int(line["qty"]),
            "notes": (line.get("notes") or "").strip() or None})


def _quotation(conn, tenant, indent_id, supplier_id) -> None:
    insert(conn, QUOTES, {"tenantId": tenant, "code": next_code(conn, tenant, "QTN"),
                          "indentId": indent_id, "supplierId": supplier_id,
                          "status": "Requested"})


def _set(conn, table, tenant, row_id, values) -> None:
    """Repository.update: updatedAt always moves."""
    row = find(conn, table, tenant, row_id)
    if row:
        update(conn, table, row, {**values, "updatedAt": datetime.now(UTC).replace(tzinfo=None)},
               touch=False)


def _state(conn, indent) -> tuple[list, dict]:
    items = _rows(conn, ITEMS, indent["tenantId"], "indentId", indent["id"])
    return items, actions(indent["status"], sum(1 for i in items if i["purchaseOrderId"]))


def _assert_not_ordered(conn, tenant, quotation, items) -> None:
    awarded = [str(i["awardedQuotationItemId"]) for i in items if i["awardedQuotationItemId"]]
    if awarded and any(r["quotationId"] == quotation["id"]
                       for r in _by_ids(conn, QUOTE_ITEMS, tenant, awarded).values()):
        raise ApiError(409, f"Items have already been ordered on {quotation['code']};"
                            " its rates can no longer be changed.")


def _refresh(conn, indent) -> None:
    if indent["status"] in ("Closed", "Cancelled"):
        return
    tenant = indent["tenantId"]
    quotations = _rows(conn, QUOTES, tenant, "indentId", indent["id"])
    items = _rows(conn, ITEMS, tenant, "indentId", indent["id"])
    if items and sum(1 for i in items if i["purchaseOrderId"]) >= len(items):
        status = "Ordered"
    elif any(q["status"] == "Received" for q in quotations):
        status = "Quoted"
    elif indent["sentAt"] or any(q["sentAt"] for q in quotations):
        status = "Sent"
    else:
        status = "Draft"
    if status != indent["status"]:
        _set(conn, INDENTS, tenant, indent["id"], {"status": status})
        indent["status"] = status


def create(conn, request, user, body) -> dict:
    tenant = user.tenant_id
    lines = merge_lines(body["items"])
    medicines = _medicines(conn, tenant, [x["medicineId"] for x in lines])
    ids = body.get("supplierIds")
    suppliers = _suppliers(conn, tenant, ids) if ids else []
    code = next_code(conn, tenant, "PIN")
    indent = insert(conn, INDENTS, {
        "tenantId": tenant, "code": code, "status": "Draft",
        "source": body.get("source") or "Manual",
        "requiredBy": (body.get("requiredBy") or "")[:10] or None,
        "notes": (body.get("notes") or "").strip() or None, "createdBy": user.id})
    _save_items(conn, tenant, indent["id"], lines, medicines)
    for supplier in suppliers:
        _quotation(conn, tenant, indent["id"], supplier["id"])
    journal(conn, request, user, "CREATE", INDENT, indent["id"], None,
            {"code": code, "items": len(lines), "suppliers": len(suppliers)})
    return detail(conn, tenant, indent["id"])


def edit(conn, request, user, indent_id, body) -> dict:
    tenant = user.tenant_id
    lines = merge_lines(body["items"])
    indent = _indent(conn, tenant, indent_id, lock=True)
    if not _state(conn, indent)[1]["editItems"]:
        raise ApiError(409, f"{indent['code']} is {indent['status'].lower()}; its items can only"
                            " be changed before any supplier has quoted.")
    medicines = _medicines(conn, tenant, [x["medicineId"] for x in lines])
    repo.delete_items(conn, tenant, indent_id)
    _save_items(conn, tenant, indent_id, lines, medicines)
    _set(conn, INDENTS, tenant, indent_id, {
        "requiredBy": (body.get("requiredBy") or "")[:10] or None,
        "notes": (body.get("notes") or "").strip() or None})
    journal(conn, request, user, "UPDATE", INDENT, indent_id, None,
            {"code": indent["code"], "items": len(lines)})
    return detail(conn, tenant, indent_id)


def end(conn, request, user, indent_id, status, reason) -> dict:
    tenant = user.tenant_id
    indent = _indent(conn, tenant, indent_id, lock=True)
    if not _state(conn, indent)[1]["close" if status == "Closed" else "cancel"]:
        raise ApiError(409, (
            f"{indent['code']} cannot be cancelled: it is {indent['status'].lower()} or already"
            " has purchase orders. Close it instead." if status == "Cancelled"
            else f"{indent['code']} is {indent['status'].lower()} and cannot be closed."))
    reason = (reason or "").strip() or None
    _set(conn, INDENTS, tenant, indent_id,
         {"status": status, "closedAt": datetime.now(UTC), "closeReason": reason})
    journal(conn, request, user, "STATUS_CHANGE", INDENT, indent_id,
            {"status": indent["status"]}, {"status": status, "reason": reason})
    return detail(conn, tenant, indent_id)


def add_suppliers(conn, request, user, indent_id, body) -> dict:
    tenant = user.tenant_id
    indent = _indent(conn, tenant, indent_id, lock=True)
    if not _state(conn, indent)[1]["addSuppliers"]:
        raise ApiError(409, f"{indent['code']} is {indent['status'].lower()};"
                            " no more suppliers can be asked.")
    suppliers = _suppliers(conn, tenant, body["supplierIds"])
    existing = _rows(conn, QUOTES, tenant, "indentId", indent_id)
    asked = {q["supplierId"] for q in existing}
    fresh = [s for s in suppliers if s["id"] not in asked]
    if not fresh:
        raise bad_request("Those suppliers are already on this indent.")
    if len(existing) + len(fresh) > MAX_SUPPLIERS:
        raise bad_request(f"An indent can go to at most {MAX_SUPPLIERS} suppliers.")
    for supplier in fresh:
        _quotation(conn, tenant, indent_id, supplier["id"])
    journal(conn, request, user, "UPDATE", INDENT, indent_id, None,
            {"code": indent["code"], "suppliersAdded": [s["name"] for s in fresh]})
    return detail(conn, tenant, indent_id)


def remove_quotation(conn, request, user, indent_id, quotation_id) -> dict:
    tenant = user.tenant_id
    indent = _indent(conn, tenant, indent_id, lock=True)
    allowed = _state(conn, indent)[1]["addSuppliers"]
    quotation = _find_quotation(conn, tenant, indent_id, quotation_id)
    if not allowed:
        raise ApiError(409, f"{indent['code']} is {indent['status'].lower()}.")
    if quotation["status"] == "Received":
        raise ApiError(409, "This supplier has already quoted. Mark the quotation declined"
                            " instead of removing it.")
    soft_delete(conn, QUOTES, tenant, quotation_id)
    _refresh(conn, indent)
    journal(conn, request, user, "DELETE", QUOTATION, quotation_id,
            {"code": quotation["code"]}, None)
    return detail(conn, tenant, indent_id)


def send(engine, request, user, indent_id, quotation_id, body) -> dict:
    tenant = user.tenant_id
    with engine.connect() as conn:
        indent = _indent(conn, tenant, indent_id)
        allowed = _state(conn, indent)[1]["addSuppliers"]
        quotation = _find_quotation(conn, tenant, indent_id, quotation_id)
        supplier = find(conn, "pharmacy_suppliers", tenant, quotation["supplierId"]) or {}
    if not allowed:
        raise ApiError(409, f"{indent['code']} is {indent['status'].lower()}.")
    if quotation["status"] != "Requested":
        raise ApiError(409, f"{supplier.get('name') or 'This supplier'} has already "
                            f"{'quoted' if quotation['status'] == 'Received' else 'declined'};"
                            " there is nothing to send.")
    channels = [c for c in body["channels"] if c != "manual"]
    attempts = _dispatch(engine, user, indent, quotation, supplier, channels) if channels else []
    if "manual" in body["channels"]:
        attempts.append({"channel": "manual", "status": "SENT", "reason": None})
    sent = [a["channel"] for a in attempts if a["status"] == "SENT"]
    if sent:
        with engine.begin() as conn:
            locked = _indent(conn, tenant, indent_id, lock=True)
            now = datetime.now(UTC)
            _set(conn, QUOTES, tenant, quotation_id, {"sentAt": now, "sentVia": ",".join(sent)})
            if not locked["sentAt"]:
                _set(conn, INDENTS, tenant, indent_id, {"sentAt": now})
                locked["sentAt"] = now
            _refresh(conn, locked)
            journal(conn, request, user, "UPDATE", QUOTATION, quotation_id, None,
                    {"code": quotation["code"], "sentVia": sent})
    with engine.connect() as conn:
        return {"attempts": attempts, "delivered": bool(sent),
                "indent": detail(conn, tenant, indent_id)}


def _dispatch(engine, user, indent, quotation, supplier, channels) -> list:
    tenant = user.tenant_id
    with engine.connect() as conn:
        clinic = letterhead(conn, tenant)["clinicName"]
        items = _sort_items(_rows(conn, ITEMS, tenant, "indentId", indent["id"]))
        pdf = _render(conn, tenant, indent, quotation, supplier or None) \
            if "email" in channels else None
    hidden = len(items) - 25
    note = (indent["notes"] or "").strip()
    message = "\n".join([
        f"Dear {supplier.get('name') or 'Supplier'},", "",
        f"{clinic} requests your best quotation for the items below (ref {quotation['code']}"
        f" / {indent['code']}).", "",
        *(f"{n}. {i['medicineName']} - {i['qty']}" for n, i in enumerate(items[:25], 1)),
        *([f"…and {hidden} more; see the attached request."] if hidden > 0 else []), "",
        "Please quote rate, discount, GST %, free quantity (scheme) and delivery time for each"
        " item.",
        *([f"Required by: {indent['requiredBy']}."] if indent["requiredBy"] else []),
        *([f"Note: {note}"] if note else []), "", "Thank you,", clinic])
    title = f"Request for quotation {quotation['code']} from {clinic}"
    attempts = []
    for channel in channels:
        try:
            status, reason = send_and_log(
                engine, tenant, "pharmacy_rfq_sent", channel, title, message, template_key="rfq",
                user_id=user.id, entity_type=QUOTATION, entity_id=quotation["id"],
                source="pharmacy",
                phone=supplier.get("phone") if channel == "whatsapp" else None,
                email=supplier.get("email") if channel == "email" else None,
                attachments=[(f"rfq-{quotation['code']}.pdf", pdf, "application/pdf")]
                if channel == "email" and pdf else None)
        except Exception as error:
            logger.warning("RFQ dispatch failed: %s", type(error).__name__)
            status, reason = "FAILED", "dispatch_error"
        attempts.append({"channel": channel, "status": status, "reason": reason})
    return attempts


def record(conn, request, user, indent_id, quotation_id, body) -> dict:
    tenant = user.tenant_id
    indent = _indent(conn, tenant, indent_id, lock=True)
    items, allowed = _state(conn, indent)
    if not allowed["recordQuotes"]:
        raise ApiError(409, f"{indent['code']} is {indent['status'].lower()}; quotations can no"
                            " longer be recorded on it.")
    quotation = _find_quotation(conn, tenant, indent_id, quotation_id)
    _assert_not_ordered(conn, tenant, quotation, items)
    by_id = {str(i["id"]): i for i in items}
    seen, rows = set(), []
    for line in body["lines"]:
        item = by_id.get(line["indentItemId"])
        if not item:
            raise bad_request("A quoted line is not an item on this indent.")
        if item["id"] in seen:
            raise bad_request(f"{item['medicineName']} is quoted twice.")
        seen.add(item["id"])
        available = line["available"]
        if available and (line["qty"] < 1 or line["rate"] <= 0):
            raise bad_request(f"{item['medicineName']}: enter the quantity and rate, or mark it"
                              " not available.")
        pricing = {k: (line.get(k) or 0) if available else 0
                   for k in ("qty", "freeQty", "rate", "discountPercent", "gstPercent")}
        priced = price(pricing["qty"], pricing["freeQty"], pricing["rate"],
                       pricing["discountPercent"], pricing["gstPercent"])
        rows.append({"tenantId": tenant, "quotationId": quotation_id, "indentItemId": item["id"],
                     "medicineId": item["medicineId"], "available": available, **pricing,
                     "qty": int(pricing["qty"]), "freeQty": int(pricing["freeQty"]),
                     "netRate": priced["netRate"], "landedUnitCost": priced["landedUnitCost"],
                     "remarks": (line.get("remarks") or "").strip() or None})
    if not any(r["available"] for r in rows):
        raise bad_request(
            "Every item is marked not available. Mark the quotation declined instead.")
    repo.delete_quote_items(conn, tenant, quotation_id)
    for row in rows:
        insert(conn, QUOTE_ITEMS, row)

    def stripped(key):
        return (body.get(key) or "").strip() or None

    days = body.get("deliveryDays")
    _set(conn, QUOTES, tenant, quotation_id, {
        "status": "Received", "supplierRef": stripped("supplierRef"),
        "quotedOn": (body.get("quotedOn") or today())[:10],
        "validUntil": (body.get("validUntil") or "")[:10] or None,
        "deliveryDays": None if days is None else int(days),
        "paymentTerms": stripped("paymentTerms"), "notes": stripped("notes"),
        "receivedAt": datetime.now(UTC), "recordedBy": user.id})
    _refresh(conn, indent)
    journal(conn, request, user, "UPDATE", QUOTATION, quotation_id, None,
            {"code": quotation["code"], "status": "Received", "lines": len(rows)})
    return detail(conn, tenant, indent_id)


def decline(conn, request, user, indent_id, quotation_id, body) -> dict:
    tenant = user.tenant_id
    indent = _indent(conn, tenant, indent_id, lock=True)
    items, allowed = _state(conn, indent)
    if not allowed["recordQuotes"]:
        raise ApiError(409, f"{indent['code']} is {indent['status'].lower()}.")
    quotation = _find_quotation(conn, tenant, indent_id, quotation_id)
    _assert_not_ordered(conn, tenant, quotation, items)
    _set(conn, QUOTES, tenant, quotation_id, {
        "status": "Declined",
        "notes": (body.get("reason") or "").strip() or quotation["notes"]})
    _refresh(conn, indent)
    journal(conn, request, user, "STATUS_CHANGE", QUOTATION, quotation_id,
            {"status": quotation["status"]}, {"status": "Declined"})
    return detail(conn, tenant, indent_id)


# ------------------------------------------------------------------ ordering

def create_purchase_order(conn, user, dto, indent_id, quotation_id) -> dict:
    """TenantPharmacyService.createPurchaseOrderWithin."""
    tenant = user.tenant_id
    supplier = repo.find_active_supplier(conn, tenant, dto["supplierId"])
    if not supplier:
        raise bad_request("Supplier does not exist in tenant scope.")
    ids = list({str(x["medicineId"]).lower() for x in dto["items"]})
    medicines = {str(r["id"]): r for r in _active(conn, "pharmacy_medicines", tenant, ids)}
    if len(medicines) != len(ids):
        raise bad_request("One or more medicines are invalid for tenant scope.")
    code = next_code(conn, tenant, "PO")
    amounts = [x["qty"] * x["unitPrice"] for x in dto["items"]]
    subtotal = sum(amounts)
    gst = sum(a * (x.get("gstPercent") or 0) / 100 for a, x in zip(amounts, dto["items"]))
    order = insert(conn, "pharmacy_purchase_orders", {
        "tenantId": tenant, "code": code, "supplierId": supplier["id"],
        "orderDate": dto["orderDate"], "expectedDelivery": dto.get("expectedDelivery"),
        "status": "Draft", "subtotal": subtotal, "gstAmount": gst, "totalAmount": subtotal + gst,
        "notes": (dto.get("notes") or "").strip() or None, "createdBy": user.id,
        "purchaseIndentId": indent_id, "quotationId": quotation_id})
    for item, amount in zip(dto["items"], amounts):
        medicine = medicines[str(item["medicineId"]).lower()]
        insert(conn, "pharmacy_purchase_order_items", {
            "tenantId": tenant, "purchaseOrderId": order["id"], "medicineId": medicine["id"],
            "medicineName": medicine["name"], "qty": int(item["qty"]),
            "freeQty": int(item.get("freeQty") or 0), "receivedQty": 0,
            "unitPrice": item["unitPrice"], "gstPercent": item.get("gstPercent") or 0,
            "amount": amount})
    update(conn, "pharmacy_suppliers", supplier,
           {"totalOrders": supplier["totalOrders"] + 1,
            "lastOrderDate": date.fromisoformat(dto["orderDate"])})
    return {"id": str(order["id"]), "code": code, "supplierName": supplier["name"],
            "status": order["status"], "totalAmount": num(order["totalAmount"])}


def _expected(order_date: str, explicit, days) -> str | None:
    if explicit:
        return explicit[:10]
    if days is None or days < 0:
        return None
    try:
        return (date.fromisoformat(order_date[:10]) + timedelta(days=int(days))).isoformat()
    except ValueError:
        return None


def order_from_quotations(conn, request, user, indent_id, body) -> tuple:
    tenant = user.tenant_id
    indent = _indent(conn, tenant, indent_id, lock=True)
    items, allowed = _state(conn, indent)
    if not allowed["order"]:
        raise ApiError(409, "Record at least one supplier quotation before ordering."
                       if indent["status"] in ("Draft", "Sent") else
                       f"{indent['code']} is {indent['status'].lower()};"
                       " nothing more can be ordered from it.")
    quotations = {str(q["id"]): q for q in _rows(conn, QUOTES, tenant, "indentId", indent_id)}
    offers: dict = {}
    for quotation in quotations.values():
        for line in _rows(conn, QUOTE_ITEMS, tenant, "quotationId", quotation["id"]):
            offers.setdefault(str(line["indentItemId"]), []).append(
                (offer(quotation, line), line))
    by_id = {str(i["id"]): i for i in items}
    seen, awarded = set(), []
    for award in body["awards"]:
        item = by_id.get(award["indentItemId"])
        if not item:
            raise bad_request("An awarded line is not an item on this indent.")
        name = item["medicineName"]
        if item["id"] in seen:
            raise bad_request(f"{name} is awarded twice.")
        seen.add(item["id"])
        if item["purchaseOrderId"]:
            raise ApiError(409, f"{name} is already on a purchase order.")
        entries = offers.get(str(item["id"]), [])
        chosen, line = next((e for e in entries
                             if e[0]["quotationItemId"] == award["quotationItemId"]),
                            (None, None))
        best = lowest([e[0] for e in entries])
        reason = (award.get("reason") or "").strip() or None
        if not chosen:
            raise bad_request(f"The chosen offer for {name} is not a quotation for this line.")
        if not orderable(chosen):
            raise bad_request(f"The chosen offer for {name} cannot be ordered: the supplier has"
                              " not quoted it, or quoted it as unavailable.")
        if best and chosen is not best and chosen["landed"] > best["landed"] and not reason:
            raise bad_request(f"{name}: say why this supplier was chosen over the lowest offer.")
        awarded.append({"item": item, "line": line, "offer": chosen, "reason": reason})
    planned: dict = {}
    for entry in awarded:
        planned.setdefault(entry["offer"]["quotationId"], []).append(entry)
    created = []
    for quotation_id, entries in planned.items():
        quotation = quotations[quotation_id]
        free = [f"{e['item']['medicineName']} +{e['line']['freeQty']}"
                for e in entries if e["line"]["freeQty"] > 0]
        ref = f" (supplier ref {quotation['supplierRef']})" if quotation["supplierRef"] else ""
        notes = [f"Raised from quotation {quotation['code']}{ref} against indent"
                 f" {indent['code']}."]
        if free:
            notes.append(f"Free goods quoted: {', '.join(free)}.")
        order = create_purchase_order(conn, user, {
            "supplierId": entries[0]["offer"]["supplierId"],
            "orderDate": body["orderDate"][:10],
            "expectedDelivery": _expected(body["orderDate"], body.get("expectedDelivery"),
                                          quotation["deliveryDays"]),
            "items": [{"medicineId": str(e["item"]["medicineId"]), "qty": e["line"]["qty"],
                       "freeQty": max(0, e["line"]["freeQty"] or 0),
                       "unitPrice": num(e["line"]["netRate"]),
                       "gstPercent": num(e["line"]["gstPercent"])} for e in entries],
            "notes": " ".join(notes)}, indent["id"], quotation["id"])
        for e in entries:
            _set(conn, ITEMS, tenant, e["item"]["id"], {
                "awardedQuotationItemId": e["line"]["id"], "awardReason": e["reason"],
                "purchaseOrderId": order["id"]})
        created.append(order)
    _refresh(conn, indent)
    journal(conn, request, user, "CREATE", INDENT, indent_id, None,
            {"code": indent["code"], "purchaseOrders": [o["code"] for o in created]})
    return {"created": created, "indent": detail(conn, tenant, indent_id)}, indent


def direct_order(conn, request, user, indent_id, body) -> tuple:
    tenant = user.tenant_id
    indent = _indent(conn, tenant, indent_id, lock=True)
    items, allowed = _state(conn, indent)
    if not allowed["directOrder"]:
        raise ApiError(409, f"{indent['code']} is {indent['status'].lower()};"
                            " nothing more can be ordered from it.")
    by_id = {str(i["id"]): i for i in items}
    seen, lines = set(), []
    for line in body["lines"]:
        item = by_id.get(line["indentItemId"])
        if not item:
            raise bad_request("An ordered line is not an item on this indent.")
        if item["id"] in seen:
            raise bad_request(f"{item['medicineName']} is listed twice.")
        seen.add(item["id"])
        if item["purchaseOrderId"]:
            raise ApiError(409, f"{item['medicineName']} is already on a purchase order.")
        lines.append((item, line))
    notes = [f"Raised directly from indent {indent['code']}, without a supplier quotation."]
    if (body.get("notes") or "").strip():
        notes.append(body["notes"].strip())
    order = create_purchase_order(conn, user, {
        "supplierId": body["supplierId"], "orderDate": body["orderDate"][:10],
        "expectedDelivery": (body.get("expectedDelivery") or "")[:10] or None,
        "items": [{"medicineId": str(i["medicineId"]), "qty": x["qty"],
                   "unitPrice": x["unitPrice"], "gstPercent": x.get("gstPercent") or 0}
                  for i, x in lines],
        "notes": " ".join(notes)}, indent["id"], None)
    for item, _ in lines:
        _set(conn, ITEMS, tenant, item["id"], {
            "awardedQuotationItemId": None,
            "awardReason": "Ordered directly, without a quotation",
            "purchaseOrderId": order["id"]})
    _refresh(conn, indent)
    journal(conn, request, user, "CREATE", INDENT, indent_id, None,
            {"code": indent["code"], "purchaseOrders": [order["code"]], "direct": True})
    return {"created": [order], "indent": detail(conn, tenant, indent_id)}, indent


def rupees(amount) -> str:
    """Intl en-IN currency format."""
    value = float(amount or 0)
    whole, _, paise = f"{abs(value):.2f}".partition(".")
    head, tail = whole[:-3], whole[-3:]
    groups = []
    while head:
        head, last = head[:-2], head[-2:]
        groups.insert(0, last)
    return f"{'-' if value < 0 else ''}₹{','.join([*groups, tail])}.{paise}"


def notify_ordered(engine, user, indent, created) -> None:
    if not created:
        return
    orders = ", ".join(f"{o['code']} to {o['supplierName']} ({rupees(o['totalAmount'])})"
                       for o in created)
    notify_staff(engine, user.tenant_id, "staff_purchase_order",
                 user_ids=[indent["createdBy"]], actor_user_id=user.id, title="Indent ordered",
                 message=f"Your purchase indent {indent['code']} was ordered: {orders}.",
                 entity_type=INDENT, entity_id=str(indent["id"]), action_label="Open indent",
                 action_url=f"/pharmacy/reorder?tab=indents&indent={indent['id']}",
                 kind="success")
