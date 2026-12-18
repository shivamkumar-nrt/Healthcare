"""POST pharmacy/medicines/import: the medicine template and a billing system's stock register."""

import re
from datetime import datetime

from app.core import pharmacy_importers as imp
from app.core import pharmacy_stock as stock
from app.common.filters.errors import ApiError, bad_request
from app.core.dto import faults
from app.core.pharmacy_common import journal, next_code, plain
from app.modules.pharmacy_core_medicines.service import pharmacy_core_medicines_service as medicines
from app.modules.pharmacy_core_medicines.dto.pharmacy_core_medicines_dto import MEDICINE
from app.modules.pharmacy_medicine_import.dto import pharmacy_medicine_import_register_dto as register
from app.modules.pharmacy_medicine_import.dto import pharmacy_medicine_import_rows_dto as rows
from app.modules.pharmacy_medicine_import.repository import pharmacy_medicine_import_repository as repo

_BATCH_KEYS = medicines._BATCH_KEYS


def _message(error: Exception) -> str:
    from app.core.tabular import row_error_message

    return row_error_message(error)


def _validated(dto: dict) -> dict:
    """validateImportMedicineDto: the first class-validator message refuses the row."""
    problems = faults(dto, MEDICINE)
    if problems:
        raise bad_request(problems[0])
    return dto


def _is_register(filename: str, data: bytes) -> bool:
    """isStockRegisterFile: decided by the header row alone; an unreadable file is left to the parser."""
    try:
        sheet, _ = imp.sheet_rows(filename, data)
        return register.REGISTER_SPEC.find_header_row(sheet) >= 0
    except Exception:
        return False


def import_medicines(engine, request, user, filename: str, data: bytes, warehouse_id, pharmacy_id) -> dict:
    is_register = _is_register(filename, data)
    parsed = imp.parse_import_rows(
        filename, data, register.REGISTER_SPEC if is_register else rows.MEDICINE_SPEC)
    result = imp.import_result(**({"skippedRows": []} if is_register else {}))
    suppliers = {}
    if is_register:
        with engine.connect() as conn:
            for supplier in repo.active_suppliers(conn, user.tenant_id):
                suppliers[_key(supplier["name"])] = str(supplier["id"])
    for row in parsed:
        try:
            if is_register:
                outcome = register.row_to_medicine(row)
                if outcome["kind"] == "ignore":
                    continue
                if outcome["kind"] == "skip":
                    result["skippedRows"].append({"row": row.number, "message": outcome["reason"]})
                    continue
                if outcome["kind"] == "error":
                    raise bad_request(outcome["message"])
                dto = dict(outcome["dto"])
                supplier_id = suppliers.get(_key(outcome["supplierName"])) \
                    if outcome["supplierName"] else None
                if supplier_id:
                    dto["supplierId"] = supplier_id
                note = outcome["provenance"] or None
            else:
                dto, note = rows.row_to_medicine(row), None
            action = _upsert(engine, request, user, filename, _validated(dto), row.number,
                             warehouse_id, pharmacy_id, note)
            result["successCount"] += 1
            result["createdCount" if action == "created" else "updatedCount"] += 1
        except Exception as error:
            result["failureCount"] += 1
            result["rowErrors"].append({"row": row.number, "message": _message(error)})
    return result


def _key(value: str) -> str:
    return re.sub(r"[^a-z0-9]", "", value.lower())


def _upsert(engine, request, user, filename, dto, row_number, warehouse_id, pharmacy_id, note) -> str:
    name = imp.scalar_text(dto.get("name")).strip()
    if not name:
        raise bad_request("Medicine name is required.")
    strength = imp.scalar_text(dto.get("strength")).strip()
    pack = imp.scalar_text(dto.get("packSize")).strip()
    source = f"Imported from {filename} row {row_number}{f' · {note}' if note else ''}"
    with stock.write_tx(engine) as conn:
        existing = repo.find_existing_medicine(conn, user.tenant_id, name, strength, pack)
        if existing:
            _update(conn, request, user, str(existing["id"]), dto, source, warehouse_id, pharmacy_id)
            return "updated"
        _create(conn, request, user, dto, source, warehouse_id, pharmacy_id)
        return "created"


def _create(conn, request, user, dto, source, warehouse_id, pharmacy_id) -> None:
    """createMedicineWithManager with the import's opening-stock note."""
    tenant = user.tenant_id
    data = medicines.normalize(conn, dto, user)
    medicines._unique(conn, tenant, data)
    saved = repo.insert_medicine(conn, {
        **data, "code": next_code(conn, tenant, "MED"), "tenantId": tenant,
        "status": stock.medicine_status(data["stockQty"], data["minStockLevel"], data["expiryDate"]),
        "lastRestocked": datetime.now() if data["stockQty"] > 0 else None,
    })
    batch = None
    if data["batchNo"] and data["expiryDate"]:
        batch = stock.get_or_create_batch(conn, tenant, saved, {
            **{k: data[k] for k in _BATCH_KEYS}, "receivedAt": datetime.now()})
    if batch and data["stockQty"] > 0:
        location = None
        if stock.multi_location(conn, tenant):
            location = stock.receiving_location(
                conn, user, dto.get("warehouseId") or warehouse_id, dto.get("pharmacyId") or pharmacy_id)
        repo.update_medicine(conn, saved, {"stockQty": 0})
        stock.receive_into_batch(conn, user, saved, batch, data["stockQty"], {
            "referenceType": "Manual", "referenceId": saved["id"], "referenceCode": saved["code"],
            "reason": "Opening stock during medicine import", "notes": source,
            "unitPrice": data["purchasePrice"], "location": location})
    mapped = medicines.response(medicines.find_with_supplier(conn, tenant, saved["id"]))
    journal(conn, request, user, "CREATE", "medicine", saved["id"], None, medicines._journalled(mapped))
    stock.alert_if_needed(conn, saved, None)


def _update(conn, request, user, medicine_id, dto, source, warehouse_id, pharmacy_id) -> None:
    """updateMedicineWithManager with preserveSupplier and syncImportedStock."""
    tenant = user.tenant_id
    medicine = medicines.find_with_supplier(conn, tenant, medicine_id)
    old = medicines.response(medicine)
    stored = {k: plain(k, v) for k, v in medicine.items()}
    supplier_id = stored["supplierId"]
    # The supplier is kept as it is and not re-checked, so it is left out of normalising.
    data = medicines.normalize(conn, {**stored, **dto, "supplierId": None}, user)
    data["supplierId"] = supplier_id
    medicines._unique(conn, tenant, data, medicine_id)
    next_stock = data["stockQty"]
    multi = stock.multi_location(conn, tenant)
    medicine.pop("supplierName")
    repo.update_medicine(conn, medicine,
                         {k: v for k, v in data.items() if k not in ("stockQty", "supplierId")})
    batch = None
    if data["batchNo"] and data["expiryDate"]:
        batch = stock.get_or_create_batch(conn, tenant, medicine, {k: data[k] for k in _BATCH_KEYS})
    if batch:
        location = stock.receiving_location(
            conn, user, warehouse_id or dto.get("warehouseId"), pharmacy_id or dto.get("pharmacyId")) \
            if multi else None
        current = stock.batch_balances(conn, tenant, [batch["id"]], location).get(str(batch["id"]), 0) \
            if location else float(batch["stockQty"] or 0)
        delta = next_stock - current
        if delta != 0:
            if current + delta < 0:
                raise bad_request("Imported stock cannot reduce selected warehouse below zero.")
            stock.apply_batch_delta(conn, user, medicine, batch["id"], -delta, {
                "type": "Adjustment", "referenceType": "Manual", "referenceId": medicine["id"],
                "referenceCode": medicine["code"],
                "reason": "Medicine stock synchronized from import file", "notes": source,
                "unitPrice": data["purchasePrice"], "location": location})
    stock.sync_mirror(conn, tenant, medicine_id)
    updated = medicines.find_with_supplier(conn, tenant, medicine_id)
    mapped = medicines.response(updated)
    journal(conn, request, user, "UPDATE", "medicine", medicine_id, medicines._journalled(old),
            medicines._journalled(mapped))
    stock.alert_if_needed(conn, updated, old["status"])
