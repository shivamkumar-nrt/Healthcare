"""Purchase orders: list, export, create, change, and drafting them from suggestions."""

from sqlalchemy.engine import Connection

from app.common.guards.auth import User
from app.common.filters.errors import bad_request, not_found
from app.core.pharmacy_common import entity, next_code, num
from app.core.pharmacy_orders import (
    EXPORT_CAP,
    PURCHASE_SLUG,
    active_supplier,
    csv_export,
    rupees,
    tell_staff,
    today,
    units_per_pack,
)
from app.core.pharmacy_values import round2
from app.modules.pharmacy_orders_purchase.repository import pharmacy_orders_purchase_repository as repo
from app.modules.pharmacy_orders_purchase.service import pharmacy_orders_purchase_reorder_service as reorder
from app.modules.pharmacy_orders_purchase.entity.pharmacy_orders_purchase_entity import CONFIG, ITEMS, ORDERS, URL  # noqa: F401

def find_order(conn: Connection, tenant: str, order_id, lock: bool = False) -> dict:
    row = repo.find_order(conn, tenant, order_id, lock)
    if not row:
        raise not_found("Purchase order not found")
    return row


def items_of(conn: Connection, tenant: str, order_id) -> list[dict]:
    return repo.items_of(conn, tenant, order_id)


def respond(conn: Connection, rows: list) -> list[dict]:
    """toPurchaseOrderResponse with its supplier, items and each item's pack labels."""
    if not rows:
        return []
    items: dict = {}
    for item in repo.items_with_labels(conn, [str(r["id"]) for r in rows]):
        items.setdefault(str(item["purchaseOrderId"]), []).append({
            "id": str(item["id"]), "medicineId": str(item["medicineId"]),
            "medicineName": item["medicineName"], "salesUnitLabel": item["sales"] or None,
            "purchaseUnitLabel": item["purchase"] or None,
            "unitsPerPurchaseUnit": max(1, num(item["pack"]) or 1), "qty": item["qty"],
            "freeQty": num(item["freeQty"]), "receivedFreeQty": num(item["receivedFreeQty"]),
            "receivedQty": item["receivedQty"], "unitPrice": num(item["unitPrice"]),
            "gstPercent": num(item["gstPercent"]), "amount": num(item["amount"])})
    names = {str(r["id"]): r["name"] for r in repo.supplier_names(
        conn, [str(r["supplierId"]) for r in rows])}
    out = []
    for row in rows:
        shown = entity(row)
        out.append({
            **{k: shown[k] for k in ("id", "tenantId", "code", "supplierId")},
            "supplierName": names.get(str(row["supplierId"])) or "",
            **{k: shown[k] for k in ("orderDate", "expectedDelivery", "receivedDate", "status")},
            "subtotal": num(row["subtotal"]), "gstAmount": num(row["gstAmount"]),
            "totalAmount": num(row["totalAmount"]), "notes": row["notes"],
            "purchaseIndentId": shown.get("purchaseIndentId"),
            "quotationId": shown.get("quotationId"), "items": items.get(str(row["id"]), []),
            "createdAt": shown["createdAt"], "updatedAt": shown["updatedAt"]})
    return out


def one(conn: Connection, tenant: str, order_id) -> dict:
    return respond(conn, [find_order(conn, tenant, order_id)])[0]


def page(conn: Connection, tenant: str, query: dict):
    rows, meta, links = repo.paginate_orders(conn, tenant, query)
    return respond(conn, [dict(r) for r in rows]), meta, links


def export(conn: Connection, tenant: str, query: dict) -> dict:
    found, number = [], 1
    while len(found) < EXPORT_CAP:
        rows, meta, _ = page(conn, tenant, {**query, "page": number, "limit": CONFIG.max_limit})
        found += rows
        if len(rows) < CONFIG.max_limit or number >= meta["totalPages"]:
            break
        number += 1
    headers = ["Code", "Supplier", "Order Date", "Expected Delivery", "Received Date", "Status",
               "Items", "Subtotal", "GST", "Total", "Notes"]
    lines = [[o["code"], o["supplierName"], o["orderDate"], o["expectedDelivery"],
              o["receivedDate"], o["status"], len(o["items"]), o["subtotal"], o["gstAmount"],
              o["totalAmount"], o["notes"]] for o in found[:EXPORT_CAP]]
    return csv_export("pharmacy-purchase-orders", headers, lines)


def totals(items: list) -> dict:
    subtotal = sum(float(i["qty"]) * float(i["unitPrice"]) for i in items)
    gst = sum(float(i["qty"]) * float(i["unitPrice"]) * float(i.get("gstPercent") or 0) / 100
              for i in items)
    return {"subtotal": subtotal, "gstAmount": gst, "totalAmount": subtotal + gst}


def _medicines(conn, tenant: str, ids: list) -> dict:
    wanted = list({str(i).lower() for i in ids})
    # TypeORM reads an empty list of conditions as "every medicine", so no lines is refused.
    if not wanted and repo.any_medicine_exists(conn):
        raise bad_request("One or more medicines are invalid for tenant scope.")
    rows = repo.active_medicines(conn, tenant, wanted)
    if len(rows) != len({str(i) for i in ids}):
        raise bad_request("One or more medicines are invalid for tenant scope.")
    return {str(r["id"]): r for r in rows}


def _add_item(conn, tenant: str, order_id, medicine: dict, item: dict, free) -> None:
    repo.insert_item(conn, {
        "tenantId": tenant, "purchaseOrderId": order_id, "medicineId": medicine["id"],
        "medicineName": medicine["name"], "qty": int(item["qty"]), "freeQty": int(free),
        "receivedQty": 0, "unitPrice": item["unitPrice"],
        "gstPercent": item.get("gstPercent") if item.get("gstPercent") is not None else 0,
        "amount": float(item["qty"]) * float(item["unitPrice"])})


def create_within(conn: Connection, user: User, dto: dict) -> dict:
    tenant = user.tenant_id
    supplier = active_supplier(conn, tenant, dto["supplierId"])
    medicines = _medicines(conn, tenant, [i["medicineId"] for i in dto["items"]])
    order = repo.insert_order(conn, {
        "tenantId": tenant, "code": next_code(conn, tenant, "PO"), "supplierId": supplier["id"],
        "orderDate": dto["orderDate"], "expectedDelivery": dto.get("expectedDelivery"),
        "receivedDate": None, "status": "Draft", **totals(dto["items"]),
        "notes": (dto.get("notes") or "").strip() or None, "createdBy": user.id})
    for item in dto["items"]:
        _add_item(conn, tenant, order["id"], medicines[item["medicineId"].lower()], item,
                  item.get("freeQty") or 0)
    repo.bump_supplier(conn, supplier,
                       {"totalOrders": supplier["totalOrders"] + 1,
                        "lastOrderDate": dto["orderDate"]})
    return one(conn, tenant, order["id"])


def create(engine, user: User, dto: dict) -> dict:
    with engine.begin() as conn:
        made = create_within(conn, user, dto)
    count = len(dto["items"])
    tell_staff(
        engine, user.tenant_id, "staff_purchase_order", permission=PURCHASE_SLUG,
        actor_user_id=user.id, title="Purchase order to review",
        message=f"{made['code']} to {made['supplierName'] or 'the supplier'} for "
                f"{rupees(made['totalAmount'])} ({count} item{'' if count == 1 else 's'}) was raised"
                f" as {made['status']}. Review it and place it with the supplier.",
        entity_type="pharmacy_purchase_order", entity_id=made["id"], action_label="Review order",
        action_url=URL, kind="info")
    return made


def change(conn: Connection, tenant: str, order_id, dto: dict) -> dict:
    order = find_order(conn, tenant, order_id, lock=True)
    if order["status"] not in ("Draft", "Ordered"):
        raise bad_request("Only draft or ordered purchase orders can be updated.")
    active_supplier(conn, tenant, dto["supplierId"])
    medicines = _medicines(conn, tenant, [i["medicineId"] for i in dto["items"]])
    free = {str(i["medicineId"]): num(i["freeQty"]) for i in items_of(conn, tenant, order_id)}
    # The new supplierId is checked but not saved: NestJS saves the loaded relation over it.
    values = {"orderDate": dto["orderDate"], "expectedDelivery": dto.get("expectedDelivery"),
              "notes": (dto.get("notes") or "").strip() or None, **totals(dto["items"])}
    repo.rewrite_order(conn, order["id"], values)
    repo.delete_items(conn, order["id"], tenant)
    for item in dto["items"]:
        medicine = medicines[item["medicineId"].lower()]
        quantity = item.get("freeQty")
        if quantity is None:
            quantity = free.get(str(medicine["id"]), 0)
        _add_item(conn, tenant, order["id"], medicine, item, quantity)
    return one(conn, tenant, order["id"])


def change_status(engine, user: User, order_id, status: str) -> dict:
    tenant = user.tenant_id
    with engine.begin() as conn:
        order = find_order(conn, tenant, order_id, lock=True)
        previous = order["status"]
        if previous == "Received" and status != "Received":
            raise bad_request("Received purchase order status cannot be rolled back.")
        values = {"status": status}
        if status == "Received" and not order["receivedDate"]:
            values["receivedDate"] = today()
        repo.update_order(conn, order, values)
        response = one(conn, tenant, order_id)
    if previous != status:
        tell_staff(
            engine, tenant, "staff_purchase_order", user_ids=[order["createdBy"]],
            actor_user_id=user.id, title=f"Purchase order {status.lower()}",
            message=f"{order['code']} to {response['supplierName'] or 'the supplier'} "
                    f"({rupees(order['totalAmount'])}) moved from {previous} to {status}.",
            entity_type="pharmacy_purchase_order", entity_id=str(order["id"]),
            action_label="Open order", action_url=URL,
            kind="warning" if status == "Cancelled" else "info")
    return response


def draft_from_suggestions(engine, user: User, dto: dict) -> dict:
    tenant = user.tenant_id
    with engine.begin() as conn:
        suggestion = reorder.suggestions(conn, tenant, {
            "windowDays": dto.get("windowDays"), "leadTimeDays": dto.get("leadTimeDays"),
            "coverDays": dto.get("coverDays"), "groupBySupplier": True})
    wanted = set(dto["medicineIds"]) if dto.get("medicineIds") else None
    created, skipped = [], []
    order_date = dto.get("orderDate") or today()

    def skip(lines, reason):
        skipped.extend({"medicineId": x["medicineId"], "medicineName": x["medicineName"],
                        "reason": reason} for x in lines)

    for group in suggestion["groups"]:
        picked = [i for i in group["items"] if wanted is None or i["medicineId"] in wanted]
        lines = [i for i in picked if i["suggestedQty"] > 0]
        skip([i for i in picked if i["suggestedQty"] <= 0],
             "A godown holds enough. Transfer it instead of buying.")
        if not lines:
            continue
        if not group["supplierId"]:
            skip(lines, "No default supplier on the item. Set one, or add it to an order by hand"
                        " — it has not been ordered.")
            continue
        with engine.connect() as conn:
            supplier = repo.find_supplier(conn, group["supplierId"], tenant)
            if not supplier or not supplier["isActive"]:
                skip(lines, f"{group['supplierName']} is not active.")
                continue
            rates = {str(m["id"]): round2(float(m["purchasePrice"] or 0) * units_per_pack(m))
                     for m in repo.medicine_rates(
                         conn, tenant, [x["medicineId"] for x in lines])}
        notes = dto.get("notes")
        order = create(engine, user, {
            "supplierId": group["supplierId"], "orderDate": order_date,
            "notes": notes if notes is not None else
            f"Raised from reorder suggestions on {order_date}. Draft — review quantities and rates"
            " before sending.",
            "items": [{"medicineId": x["medicineId"], "qty": x["suggestedPacks"],
                       "unitPrice": rates.get(x["medicineId"], 0)} for x in lines]})
        created.append({"purchaseOrderId": order["id"], "code": order["code"],
                        "supplierId": group["supplierId"], "supplierName": supplier["name"],
                        "lineCount": len(lines), "totalAmount": order["totalAmount"]})
    return {
        "created": created, "skipped": skipped,
        "totals": {"orderCount": len(created),
                   "lineCount": sum(o["lineCount"] for o in created),
                   "totalAmount": round2(sum(o["totalAmount"] for o in created)),
                   "skippedCount": len(skipped)},
        "status": "Draft orders only. Nothing has been sent — open each one, check the quantities"
                  " and rates, then send it."}
