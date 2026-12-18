"""Therapy-room sub-stores, the indents that fill them and what was used."""

from datetime import datetime

from fastapi import Request
from sqlalchemy.engine import Connection

from app.core import pharmacy_allocate, staff_notify
from app.core import pharmacy_stock as stock
from app.common.filters.errors import bad_request, not_found
from app.core.pharmacy_common import (
    assert_record_branch,
    entity,
    find,
    insert,
    journal,
    next_code,
    num,
    update,
)
from app.core.pharmacy_values import round2
from app.modules.pharmacy_core_stores.repository import pharmacy_core_stores_repository as repo
from app.modules.pharmacy_core_stores.entity.pharmacy_core_stores_entity import DISPENSE, INDENTS_URL, STORES


def _related(conn: Connection, table: str, tenant_id: str, row_id) -> dict | None:
    """A loaded relation: a soft-deleted row comes back as null."""
    if not row_id:
        return None
    return entity(repo.related(conn, table, tenant_id, row_id))


def _user(conn, tenant_id: str, user_id) -> dict | None:
    found = _related(conn, "users", tenant_id, user_id)
    if found:
        found.pop("password", None)
    return found


def _medicine(conn, tenant_id: str, medicine_id) -> dict:
    found = find(conn, "pharmacy_medicines", tenant_id, medicine_id)
    if not found:
        raise not_found("Medicine not found")
    return found


# ------------------------------------------------------------------ stores

def list_stores(conn, tenant_id: str, include_inactive: bool) -> list:
    rows = repo.list_stores(conn, tenant_id, include_inactive)
    return [{**entity(r),
             "department": _related(conn, "departments", tenant_id, r["departmentId"]),
             "branch": _related(conn, "branches", tenant_id, r["branchId"]),
             "custodian": _user(conn, tenant_id, r["custodianUserId"]),
             "ward": _related(conn, "hospital_wards", tenant_id, r["wardId"])} for r in rows]


def _station_ward(conn, tenant_id: str, branch_id, ward_id: str, self_id) -> str:
    ward = repo.ward_with_branch(conn, tenant_id, ward_id)
    if not ward:
        raise bad_request("Ward not found for this tenant.")
    if str(ward["branchId"]) != str(branch_id):
        raise bad_request(f"{ward['name']} is in another branch, so it cannot be this"
                          " store's ward.")
    taken = repo.store_of_ward(conn, tenant_id, ward_id)
    if taken and str(taken["id"]) != str(self_id):
        raise bad_request(
            f"{ward['name']} already has a nursing station store ({taken['name']}).")
    return str(ward["id"])


def create_store(conn, request: Request, user, dto: dict) -> dict:
    tenant = user.tenant_id
    if not find(conn, "branches", tenant, dto["branchId"]):
        raise bad_request("Branch not found for this tenant.")
    code = dto["code"].strip().upper()
    if repo.store_code_taken(conn, tenant, code):
        raise bad_request(f"A department store with code {code} already exists.")
    saved = entity(insert(conn, STORES, {
        "tenantId": tenant, "name": dto["name"].strip(), "code": code,
        "departmentId": dto.get("departmentId"), "branchId": dto["branchId"],
        "wardId": _station_ward(conn, tenant, dto["branchId"], dto["wardId"], None)
        if dto.get("wardId") else None,
        "custodianUserId": dto.get("custodianUserId"),
        "description": (dto.get("description") or "").strip() or None, "isActive": True}))
    journal(conn, request, user, "CREATE", "pharmacy_department_store", saved["id"], None, saved)
    return saved


def _store(conn, tenant_id: str, store_id: str) -> dict:
    found = find(conn, STORES, tenant_id, store_id)
    if not found:
        raise not_found("Department store not found")
    return found


def assert_store_in_scope(conn, user, store_id: str) -> None:
    found = find(conn, STORES, user.tenant_id, store_id)
    if found:
        assert_record_branch(conn, user, found["branchId"])


def _on_hand(conn, tenant_id: str, store_id) -> int:
    return int(num(repo.on_hand(conn, tenant_id, store_id)["q"]))


def update_store(conn, request: Request, user, store_id: str, dto: dict) -> dict:
    tenant = user.tenant_id
    store = _store(conn, tenant, store_id)
    previous = entity(store)
    values: dict = {}
    if "name" in dto:
        values["name"] = dto["name"].strip()  # a null name fails here, as in NestJS
    if "departmentId" in dto:
        values["departmentId"] = dto["departmentId"]
    if "wardId" in dto:
        values["wardId"] = _station_ward(conn, tenant, store["branchId"], dto["wardId"],
                                         store["id"]) if dto["wardId"] else None
    if "custodianUserId" in dto:
        values["custodianUserId"] = dto["custodianUserId"]
    if "description" in dto:
        values["description"] = (dto["description"] or "").strip() or None
    if "isActive" in dto:
        if not dto["isActive"]:
            held = _on_hand(conn, tenant, store["id"])
            if held > 0:
                raise bad_request(f"{store['name']} still holds {held} unit(s). Return or consume"
                                  " them before deactivating it.")
        values["isActive"] = dto["isActive"]
    saved = entity(update(conn, STORES, store, values))
    journal(conn, request, user, "UPDATE", "pharmacy_department_store", saved["id"], previous,
            saved)
    return saved


def store_stock(conn, tenant_id: str, store_id: str) -> list:
    _store(conn, tenant_id, store_id)
    rows = repo.store_balances(conn, tenant_id, store_id)
    out = []
    for row in rows:
        medicine = _related(conn, "pharmacy_medicines", tenant_id, row["medicineId"]) or {}
        batch = _related(conn, "pharmacy_medicine_batches", tenant_id, row["batchId"]) or {}

        def money(key):
            return num(batch[key]) if batch.get(key) is not None else None

        reorder = row["reorderLevel"]
        out.append({
            "id": str(row["id"]), "medicineId": str(row["medicineId"]),
            "medicineName": medicine.get("name", str(row["medicineId"])),
            "medicineCode": medicine.get("code", ""),
            "salesUnitLabel": medicine.get("salesUnitLabel") or None,
            "purchaseUnitLabel": medicine.get("purchaseUnitLabel") or None,
            "unitsPerPurchaseUnit": max(1, int(medicine.get("unitsPerPurchaseUnit") or 1)),
            "locationType": row["locationType"],
            "warehouseId": str(row["warehouseId"]) if row["warehouseId"] else None,
            "warehouseName": None,
            "pharmacyId": str(row["pharmacyId"]) if row["pharmacyId"] else None,
            "pharmacyName": None,
            # NestJS does not load the location relations here, and no movement ever
            # matches a department balance.
            "locationLabel": "Warehouse" if row["locationType"] == "warehouse" else "Pharmacy",
            "batchId": str(row["batchId"]) if row["batchId"] else None,
            "batchNo": batch.get("batchNo"),
            "expiryDate": str(batch["expiryDate"])[:10] if batch.get("expiryDate") else None,
            "mrp": money("mrp"), "purchasePrice": money("purchasePrice"),
            "reorderLevel": reorder if reorder is not None else medicine.get("reorderLevel"),
            "stockQty": row["stockQty"], "lastMovementAt": None, "lastMovementType": None,
            "lastMovementCode": None})
    return out


# ------------------------------------------------------------------ indents

def _items(conn, indent_id) -> list[dict]:
    return repo.indent_items(conn, indent_id)


def _units(medicine: dict | None) -> dict:
    medicine = medicine or {}
    return {"salesUnitLabel": medicine.get("salesUnitLabel") or None,
            "purchaseUnitLabel": medicine.get("purchaseUnitLabel") or None,
            "unitsPerPurchaseUnit": max(1, int(medicine.get("unitsPerPurchaseUnit") or 1))}


def list_indents(conn, tenant_id: str, query: dict) -> list:
    rows = repo.list_indents(conn, tenant_id, query)
    out = []
    for row in rows:
        items = []
        for item in _items(conn, row["id"]):
            medicine = repo.medicine_any(conn, tenant_id, item["medicineId"])
            items.append({**entity(item), **_units(medicine)})
        out.append({**entity(row), "items": items,
                    "departmentStore": _related(conn, STORES, tenant_id, row["departmentStoreId"]),
                    "branch": _related(conn, "branches", tenant_id, row["branchId"])})
    return out


def get_indent(conn, tenant_id: str, indent_id) -> dict:
    row = find(conn, "pharmacy_indents", tenant_id, indent_id)
    if not row:
        raise not_found("Indent not found")
    items = []
    for item in _items(conn, row["id"]):
        medicine = _related(conn, "pharmacy_medicines", tenant_id, item["medicineId"])
        items.append({**entity(item), "medicine": medicine, **_units(medicine)})
    return {**entity(row), "items": items,
            "departmentStore": _related(conn, STORES, tenant_id, row["departmentStoreId"]),
            "branch": _related(conn, "branches", tenant_id, row["branchId"])}


def _indent_medicines(conn, tenant_id: str, ids: list) -> dict:
    unique = list(dict.fromkeys(ids))
    rows = repo.active_medicines(conn, tenant_id, unique)
    if len(rows) != len(unique):
        raise bad_request("One or more medicines are invalid for tenant scope.")
    return {str(r["id"]): r["name"] for r in rows}


def _add_items(conn, tenant_id: str, indent_id, lines: list, names: dict) -> None:
    for line in lines:
        insert(conn, "pharmacy_indent_items", {
            "tenantId": tenant_id, "indentId": indent_id, "medicineId": line["medicineId"],
            "medicineName": names.get(line["medicineId"], "Unknown"),
            "requestedQty": int(line["qty"]),
            "notes": (line.get("notes") or "").strip() or None})


def create_indent(conn, request: Request, user, dto: dict) -> dict:
    tenant = user.tenant_id
    store = _store(conn, tenant, dto["departmentStoreId"])
    if not store["isActive"]:
        raise bad_request("Department store must be active.")
    if not dto["items"]:
        raise bad_request("An indent needs at least one item.")
    names = _indent_medicines(conn, tenant, [i["medicineId"] for i in dto["items"]])
    values = {
        "tenantId": tenant, "code": next_code(conn, tenant, "IND"),
        "departmentStoreId": str(store["id"]), "branchId": str(store["branchId"]),
        "sourcePharmacyId": dto.get("sourcePharmacyId"),
        "status": "Draft" if dto.get("submit") is False else "Submitted",
        "purpose": (dto.get("purpose") or "").strip() or None,
        "requiredBy": dto.get("requiredBy"), "requestedByUserId": user.id,
        "requestedAt": datetime.now(), "notes": (dto.get("notes") or "").strip() or None}
    row = insert(conn, "pharmacy_indents", values)
    _add_items(conn, tenant, row["id"], dto["items"], names)
    saved = entity(row)
    logged = {**saved, "requiredBy": dto.get("requiredBy")}
    journal(conn, request, user, "CREATE", "pharmacy_indent", row["id"], None, logged)
    return get_indent(conn, tenant, str(row["id"]))


def _locked_indent(conn, user, indent_id: str) -> dict:
    row = find(conn, "pharmacy_indents", user.tenant_id, indent_id, lock=True)
    if not row:
        raise not_found("Indent not found")
    assert_record_branch(conn, user, row["branchId"])
    return row


def update_indent(conn, request: Request, user, indent_id: str, dto: dict) -> tuple[dict, str]:
    """Returns the indent and the status it had before."""
    tenant = user.tenant_id
    row = _locked_indent(conn, user, indent_id)
    status = row["status"]
    if status not in ("Draft", "Submitted"):
        raise bad_request(f"An indent that is {status.lower()} can no longer be edited.")
    old_items = [entity(i) for i in _items(conn, row["id"])]
    previous = {**entity(row), "items": old_items}
    values: dict = {}
    for key in ("purpose", "notes"):
        if key in dto:
            values[key] = (dto[key] or "").strip() or None
    if "requiredBy" in dto:
        values["requiredBy"] = dto["requiredBy"]
    if dto.get("submit"):
        values["status"] = "Submitted"
    if dto.get("items") is not None:
        if not dto["items"]:
            raise bad_request("An indent needs at least one item.")
        _indent_medicines(conn, tenant, [i["medicineId"] for i in dto["items"]])
        if old_items:
            # TypeORM then saves the indent with the old lines still attached, orphaning the
            # new ones (indentId set to null), which the database refuses.
            raise RuntimeError("indent lines cannot be replaced")
    saved = update(conn, "pharmacy_indents", row, values)
    journal(conn, request, user, "UPDATE", "pharmacy_indent", row["id"], previous,
            {**entity(saved), "items": old_items})
    return get_indent(conn, tenant, indent_id), status


def cancel_indent(conn, request: Request, user, indent_id: str, reason: str) -> tuple[dict, str]:
    row = _locked_indent(conn, user, indent_id)
    status = row["status"]
    if status in ("Issued", "Partially Issued"):
        raise bad_request("Stock has already been issued against this indent. Return it to the"
                          " pharmacy instead of cancelling.")
    saved = entity(update(conn, "pharmacy_indents", row, {
        "status": "Cancelled", "cancelReason": (reason or "").strip() or None}))
    journal(conn, request, user, "UPDATE", "pharmacy_indent", row["id"], None, saved)
    return get_indent(conn, user.tenant_id, indent_id), status


def _source(conn, tenant_id: str, pharmacy_id) -> dict | None:
    if stock.pos_settings(conn, tenant_id)["enableMultiplePharmacies"] is not True:
        return None
    if not pharmacy_id:
        raise bad_request("Source pharmacy is required when multiple pharmacies are enabled.")
    pharmacy = stock.pharmacy_or_404(conn, tenant_id, pharmacy_id)
    if not pharmacy["isActive"]:
        raise bad_request("Pharmacy must be active.")
    return {"type": "pharmacy", "pharmacyId": str(pharmacy["id"]),
            "warehouseId": str(pharmacy["warehouseId"]) if pharmacy["warehouseId"] else None}


def _department(store_id) -> dict:
    return {"type": "department", "departmentStoreId": str(store_id)}


def _indent_lines(conn, indent: dict, lines: list, kind: str):
    """(line, item, qty) for each line with something to move; items keep running totals."""
    for line in lines:
        items = {str(i["id"]): i for i in _items(conn, indent["id"])}
        item = items.get(line["indentItemId"])
        if not item:
            raise bad_request(f"{kind} line does not belong to this indent.")
        qty = int(line["qty"])
        if qty > 0:
            yield line, item, qty


def _logged(conn, indent: dict, store: dict | None) -> dict:
    return {**entity(indent), "items": [entity(i) for i in _items(conn, indent["id"])],
            "departmentStore": store}


def issue_indent(conn, request: Request, user, indent_id: str, dto: dict) -> dict:
    tenant = user.tenant_id
    indent = _locked_indent(conn, user, indent_id)
    refusals = {"Cancelled": "A cancelled indent cannot be issued.",
                "Issued": "This indent is already fully issued.",
                "Draft": "Submit the indent before issuing against it."}
    if indent["status"] in refusals:
        raise bad_request(refusals[indent["status"]])
    if not dto["items"]:
        raise bad_request("Nothing to issue.")
    source = _source(conn, tenant, dto.get("sourcePharmacyId") or indent["sourcePharmacyId"])
    store = _related(conn, STORES, tenant, indent["departmentStoreId"])
    notes = (dto.get("notes") or "").strip() or None
    for line, item, qty in _indent_lines(conn, indent, dto["items"], "Issue"):
        outstanding = item["requestedQty"] - item["issuedQty"]
        if qty > outstanding:
            raise bad_request(f"Cannot issue {qty} of {item['medicineName']}; only {outstanding}"
                              " remain on the indent.")
        medicine = _medicine(conn, tenant, item["medicineId"])
        allocation = pharmacy_allocate.resolve(conn, tenant, medicine, {**line, "qty": qty}, source)
        for taken in allocation["allocations"]:
            common = {"referenceType": "Indent", "referenceId": indent["id"],
                      "referenceCode": indent["code"], "notes": notes}
            stock.apply_batch_delta(conn, user, medicine, taken["batchId"], taken["qty"], {
                **common, "type": "Stock Out",
                "reason": f"Issued to {(store or {}).get('name') or 'department'}",
                "location": source, "fefoOverrideReason": allocation["overrideReason"],
                "fefoOverrideNote": allocation["overrideNote"]})
            stock.apply_batch_delta(conn, user, medicine, taken["batchId"], -taken["qty"], {
                **common, "type": "Stock In",
                "reason": f"Received from pharmacy against {indent['code']}",
                "location": _department(indent["departmentStoreId"])})
        update(conn, "pharmacy_indent_items", item, {
            "issuedQty": item["issuedQty"] + qty,
            "approvedQty": max(item["approvedQty"], item["issuedQty"] + qty)})
    full = all(i["issuedQty"] >= i["requestedQty"] for i in _items(conn, indent["id"]))
    values = {"status": "Issued" if full else "Partially Issued", "issuedByUserId": user.id,
              "issuedAt": datetime.now()}
    if not indent["approvedByUserId"]:
        values |= {"approvedByUserId": user.id, "approvedAt": datetime.now()}
    saved = update(conn, "pharmacy_indents", indent, values)
    journal(conn, request, user, "UPDATE", "pharmacy_indent", indent["id"], None,
            _logged(conn, saved, store))
    return get_indent(conn, tenant, indent_id)


def return_indent(conn, request: Request, user, indent_id: str, dto: dict) -> dict:
    tenant = user.tenant_id
    indent = _locked_indent(conn, user, indent_id)
    store = _related(conn, STORES, tenant, indent["departmentStoreId"])
    destination = _source(conn, tenant, dto.get("pharmacyId") or indent["sourcePharmacyId"])
    shelf = _department(indent["departmentStoreId"])
    notes = (dto.get("notes") or "").strip() or None
    for line, item, qty in _indent_lines(conn, indent, dto["items"], "Return"):
        held = item["issuedQty"] - item["returnedQty"] - item["consumedQty"]
        if qty > held:
            raise bad_request(f"Cannot return {qty} of {item['medicineName']}; the department"
                              f" holds {held}.")
        medicine = _medicine(conn, tenant, item["medicineId"])
        allocation = pharmacy_allocate.resolve(
            conn, tenant, medicine, {"qty": qty, "batchId": line["batchId"]}, shelf)
        for taken in allocation["allocations"]:
            common = {"type": "Returned", "referenceType": "Department Return",
                      "referenceId": indent["id"], "referenceCode": indent["code"], "notes": notes}
            stock.apply_batch_delta(conn, user, medicine, taken["batchId"], taken["qty"], {
                **common, "location": shelf,
                "reason": (dto.get("reason") or "").strip()
                or "Unused stock returned to pharmacy"})
            stock.apply_batch_delta(conn, user, medicine, taken["batchId"], -taken["qty"], {
                **common, "location": destination,
                "reason": f"Returned from {(store or {}).get('name') or 'department'}"})
        update(conn, "pharmacy_indent_items", item, {"returnedQty": item["returnedQty"] + qty})
    journal(conn, request, user, "UPDATE", "pharmacy_indent", indent["id"], None,
            _logged(conn, indent, store))
    return get_indent(conn, tenant, indent_id)


def notify_submitted(engine, user, indent: dict) -> None:
    store = (indent.get("departmentStore") or {}).get("name") or "A department"
    needed = f", needed by {indent['requiredBy']}" if indent["requiredBy"] else ""
    staff_notify.notify_staff(
        engine, user.tenant_id, "staff_pharmacy_requisition", permission_slugs=[DISPENSE],
        branch_id=indent["branchId"], actor_user_id=user.id, title="Indent to issue",
        message=f"{store} asked for {_summary(indent, 'requestedQty')} ({indent['code']}){needed}.",
        entity_type="pharmacy_indent", entity_id=indent["id"], action_label="Issue stock",
        action_url=INDENTS_URL, kind="warning")


def notify_cancelled(engine, user, indent: dict, before: str) -> None:
    if before == "Cancelled":
        return
    submitted = before != "Draft"
    store = (indent.get("departmentStore") or {}).get("name") or "the department"
    why = f": {indent['cancelReason']}" if indent["cancelReason"] else ""
    staff_notify.notify_staff(
        engine, user.tenant_id, "staff_pharmacy_requisition",
        user_ids=[indent["requestedByUserId"]],
        permission_slugs=[DISPENSE] if submitted else (),
        branch_id=indent["branchId"] if submitted else None, actor_user_id=user.id,
        title="Indent cancelled",
        message=f"{indent['code']} for {store} ({_summary(indent, 'requestedQty')}) was"
                f" cancelled{why}.",
        entity_type="pharmacy_indent", entity_id=indent["id"], action_label="Open indent",
        action_url=INDENTS_URL, kind="warning")


def notify_issued(engine, user, indent: dict) -> None:
    done = indent["status"] == "Issued"
    store = (indent.get("departmentStore") or {}).get("name") or "your department"
    rest = "" if done else "; the rest is still to come"
    staff_notify.notify_staff(
        engine, user.tenant_id, "staff_pharmacy_requisition",
        user_ids=[indent["requestedByUserId"]], actor_user_id=user.id,
        title="Indent issued" if done else "Indent partly issued",
        message=f"The pharmacy issued {indent['code']} to {store}:"
                f" {_summary(indent, 'issuedQty')}{rest}.",
        entity_type="pharmacy_indent", entity_id=indent["id"], action_label="Open indent",
        action_url=INDENTS_URL, kind="success")


def _summary(indent: dict, key: str) -> str:
    totals: dict = {}
    for item in indent["items"]:
        if item[key] > 0:
            name = (item["medicineName"] or "").strip() or "an item"
            totals[name] = totals.get(name, 0) + item[key]
    parts = [f"{name} × {qty}" for name, qty in totals.items()]
    if not parts:
        return "no items"
    if len(parts) <= 3:
        return ", ".join(parts)
    return f"{', '.join(parts[:3])} and {len(parts) - 3} more"


# ------------------------------------------------------------------ consumption

def record_consumption(conn, user, dto: dict) -> list:
    tenant = user.tenant_id
    store = _store(conn, tenant, dto["departmentStoreId"])
    reason, record = dto["reason"], dto.get("procedureRecordId")
    if reason != "Procedure" and record:
        raise bad_request("Only a procedure consumption can name a procedure record.")
    if reason == "Procedure" and not record:
        raise bad_request("A procedure consumption must name the procedure record it belongs to.")
    shelf = _department(store["id"])
    notes = (dto.get("notes") or "").strip() or None
    recorded = []
    for line in dto["items"]:
        qty = int(line["qty"])
        if qty <= 0:
            continue
        medicine = _medicine(conn, tenant, line["medicineId"])
        allocation = pharmacy_allocate.resolve(conn, tenant, medicine, {**line, "qty": qty}, shelf)
        for taken in allocation["allocations"]:
            batch = find(conn, "pharmacy_medicine_batches", tenant, taken["batchId"])
            cost = float(batch["purchasePrice"] or 0)
            stock.apply_batch_delta(conn, user, medicine, taken["batchId"], taken["qty"], {
                "type": "Stock Out",
                "referenceType": "Procedure" if reason == "Procedure" else "Manual",
                "referenceId": record or str(store["id"]), "referenceCode": None,
                "reason": f"{reason} consumption from {store['name']}", "notes": notes,
                "unitPrice": cost, "location": shelf})
            row = insert(conn, "pharmacy_consumptions", {
                "tenantId": tenant, "departmentStoreId": str(store["id"]),
                "procedureRecordId": record, "medicineId": str(medicine["id"]),
                "batchId": str(batch["id"]), "batchNo": batch["batchNo"],
                "medicineName": medicine["name"], "indentItemId": line.get("indentItemId"),
                "qty": taken["qty"], "unitCost": cost,
                "totalCost": round2(cost * taken["qty"]), "reason": reason,
                "consumedByUserId": user.id, "consumedAt": datetime.now(), "notes": notes})
            recorded.append(entity(row))
            if line.get("indentItemId"):
                item = find(conn, "pharmacy_indent_items", tenant, line["indentItemId"], lock=True)
                if item:
                    update(conn, "pharmacy_indent_items", item,
                           {"consumedQty": item["consumedQty"] + taken["qty"]})
    return recorded


def list_consumptions(conn, tenant_id: str, query: dict) -> list:
    rows = repo.list_consumptions(conn, tenant_id, query)
    return [{**entity(r),
             "departmentStore": _related(conn, STORES, tenant_id, r["departmentStoreId"]),
             "medicine": _related(conn, "pharmacy_medicines", tenant_id, r["medicineId"])}
            for r in rows]


def procedure_cost(conn, tenant_id: str, record_id: str) -> dict:
    rows = repo.procedure_consumptions(conn, tenant_id, record_id)
    lines = [{"medicineName": r["medicineName"], "batchNo": r["batchNo"], "qty": r["qty"],
              "unitCost": num(r["unitCost"]), "totalCost": num(r["totalCost"]),
              "consumedAt": entity(r)["consumedAt"]} for r in rows]
    return {"procedureRecordId": record_id, "lines": lines,
            "totalCost": num(round2(sum(float(r["totalCost"] or 0) for r in rows))),
            "itemCount": sum(r["qty"] for r in rows)}
