"""Consumables and their stock ledger."""

import math
from datetime import datetime

from sqlalchemy.engine import Engine

from app.core import dto, tabular
from app.common.filters.errors import bad_request, not_found
from app.common.interceptors.response import iso_utc
from app.modules.procedure_inventory.dto import procedure_inventory_dto as dtos
from app.modules.procedure_inventory.repository import procedure_inventory_consumables_repository as repo
from app.modules.procedure_inventory.repository import procedure_inventory_common_repository as common_repo
from app.modules.procedure_inventory.service import procedure_inventory_common_service as common
from app.modules.procedure_inventory.service import procedure_inventory_suppliers_service as suppliers
from app.modules.procedure_inventory.entity.procedure_inventory_consumables_entity import (  # noqa: F401
    ENTITY, NEAR_EXPIRY_DAYS, TABLE, TX_TABLE)


def reserved_quantities(conn, tenant_id: str, ids: list) -> dict:
    if not ids:
        return {}
    rows = repo.reserved_quantities(conn, tenant_id, ids)
    return {r[0]: common.number(r[1]) for r in rows}


def response(row, reserved: dict | None = None) -> dict:
    held = (reserved or {}).get(row["id"], 0)
    return {
        "id": row["id"], "code": row["code"], "name": row["name"], "category": row["category"],
        "unit": row["unit"], "manufacturer": row["manufacturer"], "batchNo": row["batchNo"],
        "stockQty": row["stockQty"], "reservedQty": held,
        "availableQty": max(0, row["stockQty"] - held), "usageType": row["usageType"],
        "minStockLevel": row["minStockLevel"], "maxStockLevel": row["maxStockLevel"],
        "reorderLevel": row["reorderLevel"],
        "purchasePrice": common.number(row["purchasePrice"]),
        "issuePrice": common.number(row["issuePrice"]), "expiryDate": row["expiryDate"],
        "locationLabel": row["locationLabel"], "supplierId": row["supplierId"],
        "supplierName": row["supplierName"], "status": row["status"],
        "isActive": row["isActive"], "lastRestocked": common.local_time(row["lastRestocked"]),
        "createdAt": iso_utc(row["createdAt"]), "updatedAt": iso_utc(row["updatedAt"]),
    }


def _tx_response(row) -> dict:
    return {
        "id": row["id"], "code": row["code"], "consumableId": row["consumableId"],
        "consumableName": row["consumableName"], "type": row["type"],
        "quantity": row["quantity"], "previousStock": row["previousStock"],
        "newStock": row["newStock"], "unitPrice": common.number(row["unitPrice"]),
        "amount": common.number(row["amount"]), "referenceType": row["referenceType"],
        "referenceId": row["referenceId"], "referenceCode": row["referenceCode"],
        "reason": row["reason"], "notes": row["notes"],
        "transactionDate": common.local_time(row["transactionDate"]),
        "createdAt": iso_utc(row["createdAt"]),
    }


def find(conn, tenant_id: str, consumable_id: str):
    row = repo.find(conn, tenant_id, consumable_id)
    if not row:
        raise not_found("Consumable not found")
    return row


def compute_status(stock: int, minimum: int, expiry: str | None) -> str:
    if expiry:
        midnight = datetime.fromisoformat(expiry[:10])
        days = math.floor((midnight - datetime.now()).total_seconds() / 86400)
        if days <= 0:
            return "Expired"
        if days <= NEAR_EXPIRY_DAYS:
            return "Near Expiry"
    if stock <= 0:
        return "Out of Stock"
    return "Low Stock" if stock <= minimum else "In Stock"


def _sync_statuses(engine: Engine, tenant_id: str) -> list:
    """Expiry moves with the calendar, so reading refreshes the stored status."""
    with engine.begin() as conn:
        rows = repo.status_rows(conn, tenant_id)
        found = []
        for row in rows:
            status = compute_status(row["stockQty"], row["minStockLevel"], row["expiryDate"])
            common_repo.save(conn, TABLE, row, {"status": status})
            found.append({**row, "status": status})
    return found


def list_consumables(engine: Engine, tenant_id: str, query: dict):
    _sync_statuses(engine, tenant_id)
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_all(conn, query, tenant_id)
        reserved = reserved_quantities(conn, tenant_id, [r["id"] for r in rows])
    return [response(r, reserved) for r in rows], meta, links


def summary(engine: Engine, tenant_id: str) -> dict:
    rows = _sync_statuses(engine, tenant_id)
    count = lambda status: sum(1 for r in rows if r["status"] == status)
    value = 0.0
    for row in rows:
        value += float(row["purchasePrice"]) * row["stockQty"]
    return {"total": len(rows), "inStock": count("In Stock"), "lowStock": count("Low Stock"),
            "outOfStock": count("Out of Stock"), "nearExpiry": count("Near Expiry"),
            "inventoryValue": common.number(value)}


def lookup(engine: Engine, tenant_id: str, search: str | None, limit: int) -> list:
    search = (search or "").strip().lower()
    with engine.connect() as conn:
        rows = repo.lookup(conn, tenant_id, search, limit)
        reserved = reserved_quantities(conn, tenant_id, [r["id"] for r in rows])
    return [{
        "consumableId": r["id"], "name": r["name"], "category": r["category"], "unit": r["unit"],
        # The stored price is a non-empty string in NestJS, so it always wins over purchase.
        "unitCost": common.number(r["issuePrice"]),
        "availableQty": max(0, r["stockQty"] - reserved.get(r["id"], 0)),
        "usageType": r["usageType"],
    } for r in rows]


def get(engine: Engine, tenant_id: str, consumable_id: str) -> dict:
    with engine.connect() as conn:
        row = find(conn, tenant_id, consumable_id)
        return response(row, reserved_quantities(conn, tenant_id, [row["id"]]))


def _assert_range(minimum: int, maximum: int):
    if maximum > 0 and minimum > maximum:
        raise bad_request("Minimum stock level cannot be more than the maximum stock level.")


def add_transaction(conn, tenant_id: str, user_id: str, consumable_id: str, kind: str,
                    quantity: int, previous: int, new: int, unit_price=None, **extra) -> dict:
    """One ledger row; returns it as NestJS answers, with the values as given."""
    amount = None if unit_price is None else float(unit_price) * quantity
    values = {
        "tenantId": tenant_id, "consumableId": consumable_id, "type": kind, "quantity": quantity,
        "previousStock": previous, "newStock": new, "unitPrice": unit_price,
        "referenceType": None, "referenceId": None, "referenceCode": None, "reason": None,
        "notes": None, "createdBy": user_id, **extra,
        "code": common_repo.next_code(conn, tenant_id, "PSTK"), "amount": amount,
        "transactionDate": datetime.now(),
    }
    new_id = common_repo.insert(conn, TX_TABLE, values)
    created = repo.transaction_created_at(conn, new_id)
    result = _tx_response({**values, "id": new_id, "consumableName": None, "createdAt": created})
    result["unitPrice"] = unit_price
    return result


def create(engine: Engine, request, user, body: dict) -> dict:
    with engine.begin() as conn:
        value = lambda key, otherwise: common.coalesce(body, key, otherwise)
        _assert_range(value("minStockLevel", 0), value("maxStockLevel", 0))
        suppliers.assert_scope(conn, user.tenant_id, body.get("supplierId"))
        stock = int(value("stockQty", 0))
        code = (body.get("code") or "").strip().upper()
        new_id = common_repo.insert(conn, TABLE, {
            "tenantId": user.tenant_id,
            "code": code or common_repo.next_code(conn, user.tenant_id, "PCN"),
            "name": body["name"].strip(), "category": body["category"], "unit": body["unit"],
            "manufacturer": common.trimmed(body, "manufacturer"),
            "batchNo": common.trimmed(body, "batchNo"), "stockQty": stock,
            "minStockLevel": value("minStockLevel", 0),
            "maxStockLevel": value("maxStockLevel", 0),
            "reorderLevel": value("reorderLevel", 0),
            "purchasePrice": value("purchasePrice", 0), "issuePrice": value("issuePrice", 0),
            "expiryDate": body.get("expiryDate"),
            "locationLabel": common.trimmed(body, "locationLabel"),
            "supplierId": body.get("supplierId"),
            "status": body.get("status") or compute_status(
                stock, value("minStockLevel", 0), body.get("expiryDate")),
            "usageType": value("usageType", "Single Use"), "isActive": value("isActive", True),
            "lastRestocked": datetime.now() if stock > 0 else None,
        })
        if stock > 0:
            add_transaction(conn, user.tenant_id, user.id, new_id, "Stock In", stock, 0, stock,
                            value("purchasePrice", 0), referenceType="Manual",
                            reason="Opening stock")
        result = response(find(conn, user.tenant_id, new_id))
        common.log(conn, request, user, "CREATE", ENTITY, new_id, None, result)
    return result


def update(engine: Engine, request, user, consumable_id: str, body: dict) -> dict:
    with engine.begin() as conn:
        row = find(conn, user.tenant_id, consumable_id)
        old = response(row)
        suppliers.assert_scope(conn, user.tenant_id, body.get("supplierId"))
        keep = lambda key: common.coalesce(body, key, row[key])
        values = {
            "name": body["name"].strip(), "category": body["category"], "unit": body["unit"],
            "code": (body.get("code") or "").strip().upper() or row["code"],
            "manufacturer": common.trimmed(body, "manufacturer"),
            "batchNo": common.trimmed(body, "batchNo"),
            "expiryDate": body.get("expiryDate"),
            "locationLabel": common.trimmed(body, "locationLabel"),
            "supplierId": body.get("supplierId"),
            **{k: keep(k) for k in ("minStockLevel", "maxStockLevel", "reorderLevel",
                                    "purchasePrice", "issuePrice", "usageType", "isActive")},
        }
        # NestJS saves the loaded relation over the new id: a set supplier cannot be changed.
        if row["hasSupplier"]:
            del values["supplierId"]
        _assert_range(values["minStockLevel"], values["maxStockLevel"])

        previous = row["stockQty"]
        # An explicit null counts as zero, as Math.trunc(null) does.
        stock = int(body["stockQty"] or 0) if "stockQty" in body else previous
        changed = stock != previous
        if changed:
            values["stockQty"] = stock
            if stock > previous:
                values["lastRestocked"] = datetime.now()
        # The form sends the status it loaded: a new quantity alone moves the status.
        picked = body.get("status") if not (changed and body.get("status") == row["status"]) else None
        values["status"] = picked or compute_status(
            stock, values["minStockLevel"], values["expiryDate"])
        common_repo.save(conn, TABLE, row, values)
        if changed:
            add_transaction(
                conn, user.tenant_id, user.id, row["id"],
                "Adjustment" if stock > previous else "Stock Out", abs(stock - previous),
                previous, stock, referenceType="Manual", reason="Stock corrected on edit")
        result = response(find(conn, user.tenant_id, row["id"]))
        common.log(conn, request, user, "UPDATE", ENTITY, row["id"], old, result)
    return result


def delete(engine: Engine, request, user, consumable_id: str) -> dict:
    with engine.begin() as conn:
        row = find(conn, user.tenant_id, consumable_id)
        old = response(row)
        common_repo.save(conn, TABLE, row, {"isActive": False})
        common_repo.soft_delete(conn, TABLE, row["id"])
        common.log(conn, request, user, "DELETE", ENTITY, row["id"], old, None)
    return old


def list_transactions(engine: Engine, tenant_id: str, consumable_id: str, query: dict):
    with engine.connect() as conn:
        find(conn, tenant_id, consumable_id)
        rows, meta, links = repo.paginate_transactions(conn, query, tenant_id, consumable_id)
    return [_tx_response(r) for r in rows], meta, links


def adjust_stock(engine: Engine, request, user, consumable_id: str, body: dict) -> dict:
    with engine.begin() as conn:
        row = find(conn, user.tenant_id, consumable_id)
        previous = row["stockQty"]
        quantity = int(body["quantity"])
        if quantity <= 0:
            raise bad_request("Quantity must be greater than zero.")
        direction = 1 if body["type"] in ("Stock In", "Returned", "Adjustment") else -1
        stock = previous + direction * quantity
        if stock < 0:
            raise bad_request("Stock cannot go below zero.")
        values = {"stockQty": stock,
                  "status": compute_status(stock, row["minStockLevel"], row["expiryDate"])}
        if direction > 0:
            values["lastRestocked"] = datetime.now()
        common_repo.save(conn, TABLE, row, values)
        result = add_transaction(
            conn, user.tenant_id, user.id, row["id"], body["type"], quantity, previous, stock,
            body.get("unitPrice"),
            **{k: body.get(k) for k in ("referenceType", "referenceId", "referenceCode",
                                        "reason", "notes")})
        common.log(conn, request, user, "UPDATE", "procedure_consumable_stock_transaction",
                   result["id"], None, result)
    return result


def export(engine: Engine, tenant_id: str, query: dict) -> dict:
    rows, _, _ = list_consumables(engine, tenant_id, query)
    keys = ("code", "name", "category", "unit", "stockQty", "minStockLevel", "issuePrice",
            "purchasePrice", "expiryDate", "status")
    header = ["Code", "Name", "Category", "Unit", "Stock Qty", "Min Stock", "Issue Price",
              "Purchase Price", "Expiry Date", "Status"]
    return common.csv_export("procedure-consumables", header,
                             [["" if r[k] is None else r[k] for k in keys] for r in rows])


def import_template(file_format: str | None) -> dict:
    return tabular.build_template(
        file_format, "procedure-consumable-import-template", "Consumables", {
            "name": "Sterile Gauze", "category": "Consumable", "unit": "Piece", "code": "PCN-001",
            "manufacturer": "Acme Medical", "batchNo": "B-1001", "stockQty": 100,
            "minStockLevel": 20, "maxStockLevel": 500, "reorderLevel": 50, "purchasePrice": 10,
            "issuePrice": 12, "expiryDate": "2027-01-01", "locationLabel": "Store A",
            "supplierId": "", "status": "In Stock", "usageType": "Single Use", "isActive": True,
        })


def _import_body(row: dict) -> dict:
    body = {key: common.cell(row, key) for key in ("name", "category", "unit")}
    for key in ("code", "manufacturer", "batchNo"):
        body[key] = common.optional_string(row, key)
    for key in ("stockQty", "minStockLevel", "maxStockLevel", "reorderLevel"):
        body[key] = common.optional_integer(row, key)
    for key in ("purchasePrice", "issuePrice"):
        body[key] = common.optional_number(row, key)
    body["expiryDate"] = common.optional_date(row, "expiryDate")
    for key in ("locationLabel", "supplierId", "status", "usageType"):
        body[key] = common.optional_string(row, key)
    body["isActive"] = common.optional_boolean(row, "isActive")
    return body


def import_rows(engine: Engine, request, user, filename: str, data: bytes) -> dict:
    def one(row):
        body = _import_body(row)
        faults = dto.faults(body, dtos.CONSUMABLE)
        if faults:
            raise bad_request(faults[0])
        code = (body["code"] or "").strip()
        with engine.connect() as conn:
            existing = common_repo.find_existing_id(
                conn, TABLE, user.tenant_id, bool(code), (code or body["name"].strip()).lower())
        if existing:
            # An empty stock cell keeps the stored quantity.
            if body["stockQty"] is None:
                del body["stockQty"]
            update(engine, request, user, existing, body)
            return "updatedCount"
        create(engine, request, user, body)
        return "createdCount"

    return common.run_import(filename, data, ("name", "category", "unit"), one)
