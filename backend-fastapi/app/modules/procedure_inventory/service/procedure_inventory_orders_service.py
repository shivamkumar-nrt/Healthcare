"""Consumable purchase orders."""

from datetime import datetime

from sqlalchemy.engine import Engine

from app.common.filters.errors import bad_request, not_found
from app.common.interceptors.response import iso_utc
from app.modules.procedure_inventory.repository import procedure_inventory_common_repository as common_repo
from app.modules.procedure_inventory.repository import procedure_inventory_orders_repository as repo
from app.modules.procedure_inventory.service import procedure_inventory_common_service as common
from app.modules.procedure_inventory.service import procedure_inventory_consumables_service as consumables
from app.modules.procedure_inventory.service import procedure_inventory_suppliers_service as suppliers
from app.modules.procedure_inventory.entity.procedure_inventory_orders_entity import ENTITY, ITEMS, TABLE


def _items(conn, order_id: str) -> list:
    return repo.items(conn, order_id)


def response(conn, row) -> dict:
    return {
        "id": row["id"], "code": row["code"], "supplierId": row["supplierId"],
        "supplierName": row["supplierName"] or "", "orderDate": row["orderDate"],
        "expectedDelivery": row["expectedDelivery"], "receivedDate": row["receivedDate"],
        "status": row["status"], "subtotal": common.number(row["subtotal"]),
        "gstAmount": common.number(row["gstAmount"]),
        "totalAmount": common.number(row["totalAmount"]), "notes": row["notes"],
        "items": [{
            "id": i["id"], "consumableId": i["consumableId"],
            "consumableName": i["consumableName"], "unit": i["unit"], "qty": i["qty"],
            "receivedQty": i["receivedQty"], "unitPrice": common.number(i["unitPrice"]),
            "gstPercent": common.number(i["gstPercent"]), "amount": common.number(i["amount"]),
        } for i in _items(conn, row["id"])],
        "createdAt": iso_utc(row["createdAt"]), "updatedAt": iso_utc(row["updatedAt"]),
    }


def find(conn, tenant_id: str, order_id: str):
    row = repo.find(conn, tenant_id, order_id)
    if not row:
        raise not_found("Purchase order not found")
    return row


def _current(conn, tenant_id, order_id) -> dict:
    return response(conn, find(conn, tenant_id, order_id))


def list_orders(engine: Engine, tenant_id: str, query: dict):
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_all(conn, query, tenant_id)
        return [response(conn, r) for r in rows], meta, links


def get(engine: Engine, tenant_id: str, order_id: str) -> dict:
    with engine.connect() as conn:
        return _current(conn, tenant_id, order_id)


def _new_items(conn, tenant_id: str, items: list) -> list[dict]:
    lines = []
    for item in items:
        consumable = consumables.find(conn, tenant_id, item["consumableId"])
        lines.append({
            "tenantId": tenant_id, "consumableId": consumable["id"],
            "consumableName": consumable["name"], "qty": int(item["qty"]), "receivedQty": 0,
            "unitPrice": item["unitPrice"],
            "gstPercent": common.coalesce(item, "gstPercent", 0),
            "amount": item["qty"] * item["unitPrice"],
        })
    return lines


def _totals(lines: list[dict]) -> dict:
    subtotal = gst = 0.0
    for line in lines:
        subtotal += line["qty"] * line["unitPrice"]
    for line in lines:
        gst += line["qty"] * line["unitPrice"] * line["gstPercent"] / 100
    return {"subtotal": subtotal, "gstAmount": gst, "totalAmount": subtotal + gst}


def create(engine: Engine, request, user, body: dict) -> dict:
    with engine.begin() as conn:
        suppliers.assert_scope(conn, user.tenant_id, body["supplierId"])
        lines = _new_items(conn, user.tenant_id, body["items"])
        order_id = common_repo.insert(conn, TABLE, {
            "tenantId": user.tenant_id, "supplierId": body["supplierId"],
            "code": common_repo.next_code(conn, user.tenant_id, "PPO"),
            "orderDate": body["orderDate"], "expectedDelivery": body.get("expectedDelivery"),
            "status": "Draft", **_totals(lines), "notes": common.trimmed(body, "notes"),
            "createdBy": user.id,
        })
        for line in lines:
            common_repo.insert(conn, ITEMS, {**line, "purchaseOrderId": order_id})
        result = _current(conn, user.tenant_id, order_id)
        suppliers.add_order(conn, body["supplierId"])
        common.log(conn, request, user, "CREATE", ENTITY, order_id, None, result)
    return result


def update(engine: Engine, request, user, order_id: str, body: dict) -> dict:
    with engine.begin() as conn:
        row = find(conn, user.tenant_id, order_id)
        old = response(conn, row)
        if row["status"] not in ("Draft", "Ordered"):
            raise bad_request("Only draft or ordered purchase orders can be edited.")
        suppliers.assert_scope(conn, user.tenant_id, body["supplierId"])
        repo.delete_items(conn, row["id"])
        lines = _new_items(conn, user.tenant_id, body["items"])
        values = {"supplierId": body["supplierId"], "orderDate": body["orderDate"],
                  "expectedDelivery": body.get("expectedDelivery"),
                  "notes": common.trimmed(body, "notes"), **_totals(lines)}
        # NestJS saves the loaded supplier over the new id: it cannot be changed here.
        if row["hasSupplier"]:
            del values["supplierId"]
        common_repo.save(conn, TABLE, row, values)
        for line in lines:
            common_repo.insert(conn, ITEMS, {**line, "purchaseOrderId": row["id"]})
        result = _current(conn, user.tenant_id, row["id"])
        common.log(conn, request, user, "UPDATE", ENTITY, row["id"], old, result)
    return result


def update_status(engine: Engine, request, user, order_id: str, status: str) -> dict:
    with engine.begin() as conn:
        row = find(conn, user.tenant_id, order_id)
        old = response(conn, row)
        common_repo.save(conn, TABLE, row, {"status": status})
        result = _current(conn, user.tenant_id, row["id"])
        common.log(conn, request, user, "STATUS_CHANGE", ENTITY, row["id"], old, result)
    return result


def receive(engine: Engine, request, user, order_id: str, body: dict) -> dict:
    with engine.begin() as conn:
        row = find(conn, user.tenant_id, order_id)
        old = response(conn, row)
        if row["status"] == "Cancelled":
            raise bad_request("Cancelled purchase orders cannot be received.")
        items = {i["id"]: dict(i) for i in _items(conn, row["id"])}
        for received in body["items"]:
            item = items.get(received["itemId"])
            if not item:
                raise bad_request("Purchase order item not found.")
            quantity = int(received["receivedQty"])
            total = item["receivedQty"] + quantity
            if total > item["qty"]:
                raise bad_request(
                    f"Received quantity exceeds ordered quantity for {item['consumableName']}.")
            consumable = consumables.find(conn, user.tenant_id, item["consumableId"])
            previous = consumable["stockQty"]
            stock = previous + quantity
            common_repo.save(conn, "procedure_consumables", consumable, {
                "stockQty": stock, "lastRestocked": datetime.now(),
                "status": consumables.compute_status(
                    stock, consumable["minStockLevel"], consumable["expiryDate"])})
            common_repo.save(conn, ITEMS, item, {"receivedQty": total})
            item["receivedQty"] = total
            consumables.add_transaction(
                conn, user.tenant_id, user.id, consumable["id"], "Stock In", quantity, previous,
                stock, float(item["unitPrice"]), referenceType="Purchase Order",
                referenceId=row["id"], referenceCode=row["code"],
                reason="Purchase order received")

        lines = _items(conn, row["id"])
        status = row["status"]
        if all(i["receivedQty"] >= i["qty"] for i in lines):
            status = "Received"
        elif any(i["receivedQty"] > 0 for i in lines):
            status = "Partially Received"
        received_date = body.get("receivedDate") or row["receivedDate"] or common.today_utc()
        common_repo.save(conn, TABLE, row, {
            "status": status, "receivedDate": received_date, "receivedBy": user.id})
        result = _current(conn, user.tenant_id, row["id"])
        # NestJS answers with the entity it saved, so a sent date is echoed as sent.
        result["receivedDate"] = received_date
        common.log(conn, request, user, "UPDATE", ENTITY, row["id"], old, result)
    return result
