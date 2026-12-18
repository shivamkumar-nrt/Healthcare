"""The two clinical views of what the pharmacy has handed over. No prices leave here."""

import logging
from datetime import datetime

from app.common.filters.errors import not_found
from app.core.jsnum import local_iso
from app.modules.prescription_fulfilment.repository import prescription_fulfilment_repository as repo
from app.modules.prescription_fulfilment.service import prescription_fulfilment_rules_service as rules

logger = logging.getLogger("klinivate")

# Row readers other modules (pharmacy_rx, the patient portal) borrow for their own queries.
_rows = repo.rows
_totals = repo.raw


def _dispensed(conn, tenant: str, consultation: str) -> dict:
    """Units per medicine, a substitute counted against the medicine it stood in for."""
    params = {"t": tenant, "c": consultation}
    totals: dict = {}
    for row in repo.dispensed_stock(conn, params):
        totals[str(row["medicineId"])] = int(row["qty"] or 0)
    for row in repo.substituted_sales(conn, params):
        qty = int(row["qty"] or 0)
        given, original = str(row["medicineId"]), str(row["original"])
        totals[given] = totals.get(given, 0) - qty
        totals[original] = totals.get(original, 0) + qty
    return {key: max(0, qty) for key, qty in totals.items()}


def _returned(conn, tenant: str, consultation: str) -> dict:
    """Units back on credit notes against this consultation's bills, per medicine."""
    return {str(row["medicine"]): max(0, int(row["qty"] or 0))
            for row in repo.returned_units(conn, tenant, consultation)}


def _returned_by_item(conn, tenant: str, item_ids: list) -> dict:
    if not item_ids:
        return {}
    return {str(row["saleItemId"]): int(row["qty"] or 0)
            for row in repo.returned_by_item(conn, tenant, item_ids)}


def _quantities(conn, tenant: str, matched: list, dispensed: dict) -> tuple[dict, list]:
    """Each matched line's quantity, and the newly read ones to keep. A stored reading holds
    while its wording is unchanged, and always once something has been dispensed."""
    result, fresh = {}, []
    if not matched:
        return result, fresh
    stored = {str(row["prescriptionItemId"]): row for row in repo.stored_estimates(
        conn, tenant, [item["id"] for item, _ in matched])}
    for item, medicine in matched:
        digest = rules.input_hash(item, medicine)
        done = dispensed.get(medicine["id"], 0)
        previous = stored.get(item["id"])
        if previous and (previous["inputHash"] == digest or done > 0):
            result[item["id"]] = {"qty": previous["qty"], "basis": previous["basis"] or None,
                                  "source": previous["source"]}
            continue
        read = rules.estimate_quantity(item, medicine)
        if done > 0:
            # Dispensed with no stored reading: an unreadable line was decided by the counter.
            read = ({"qty": rules.line_quantity(item["quantity"]), "source": "legacy", "basis": ""}
                    if read else
                    {"qty": done, "source": "counter", "basis": f"{done} set at the counter"})
        if not read:
            continue
        result[item["id"]] = {**read, "basis": read["basis"] or None}
        fresh.append({"t": tenant, "item": item["id"], "medicine": medicine["id"],
                      "hash": digest, **read})
    return result, fresh


def _store(engine, rows: list) -> None:
    if not rows:
        return
    try:
        with engine.begin() as conn:
            repo.store_estimates(conn, rows)
    except Exception as error:  # a failed write must not stop the screen
        logger.warning("Could not store prescription quantities: %s", type(error).__name__)


def _line(item: dict, medicine: dict | None, quantity: dict | None, dispensed: dict,
          returned: dict, refill_open: bool, today: str) -> dict:
    quantity = quantity or {"qty": rules.line_quantity(item["quantity"]), "basis": None,
                            "source": None}
    key = medicine["id"] if medicine else None
    units_per_pack = (rules.per_pack(medicine["unitsPerPurchaseUnit"])
                      if medicine and rules.is_count_unit(medicine["salesUnitLabel"]) else 1)
    state = rules.line_fulfilment(
        quantity["qty"], dispensed.get(key, 0), returned.get(key, 0), item["refillCount"],
        item["refillValidUntil"].isoformat() if item["refillValidUntil"] else None,
        item["refills"], today, rules.pack_allowance(quantity["qty"], units_per_pack))
    pending = state["pending"]
    if medicine and pending <= 0:
        pending = state["prescribed"] if refill_open and state["remaining"] > 0 else 0
    return {
        "id": item["id"], "medication": item["medication"], "dosage": item["dosage"],
        "frequency": item["frequency"], "duration": item["duration"],
        "instructions": item["instructions"], "type": item["type"],
        "matchedMedicineId": key,
        "matchedMedicineCode": medicine["code"] if medicine else None,
        "matchedMedicineName": medicine["name"] if medicine else None,
        "matchedSalesUnitLabel": (medicine["salesUnitLabel"] or None) if medicine else None,
        "matchedPurchaseUnitLabel": (medicine["purchaseUnitLabel"] or None) if medicine else None,
        "matchedUnitsPerPurchaseUnit":
            rules.per_pack(medicine["unitsPerPurchaseUnit"]) if medicine else None,
        "prescribedQty": state["prescribed"],
        "prescribedQtyBasis": quantity["basis"],
        "prescribedQtySource": quantity["source"],
        "dispensedQty": state["net"],
        "returnedQty": state["returned"],
        "pendingQty": pending,
        "maxDispensableQty": rules.max_dispensable(
            pending, quantity["source"] is not None, units_per_pack) if medicine else 0,
        "refillsAuthorised": state["authorised"],
        "refillsRemaining": state["remaining"],
        "refillValidUntil": state["validUntil"],
        # Allergies are flagged for the counter, not on this view.
        "allergyFlags": [],
    }


def _sales(conn, tenant: str, consultation: str) -> list:
    sales = repo.sales_of_consultation(conn, tenant, consultation)
    items = repo.sale_items(conn, [s["id"] for s in sales])
    back = _returned_by_item(conn, tenant, [str(i["id"]) for i in items])
    return [{
        "saleId": sale["id"], "code": sale["code"], "invoiceNumber": sale["invoiceNumber"],
        "date": (sale["invoiceDate"] or sale["createdAt"]).isoformat()[:10],
        "items": [{"medicineName": i["medicineName"], "strength": i["strength"],
                   "qty": int(i["qty"] or 0), "returnedQty": back.get(str(i["id"]), 0),
                   "substitutedForName": i["substitutedForName"]}
                  for i in items if str(i["saleId"]) == sale["id"]],
    } for sale in sales]


def consultation_fulfilment(engine, tenant: str, consultation: str) -> dict:
    params = {"t": tenant, "c": consultation}
    with engine.connect() as conn:
        found = repo.find_prescription(conn, params)
        if not found:
            raise not_found("Prescription not found.")
        prescription = found[0]
        items = repo.prescription_items(conn, prescription["id"])
        reorder = repo.open_reorder(conn, tenant, prescription["id"])
        lines, fresh = [], []
        if items:
            medicines = repo.active_medicines(conn, tenant)
            by_id = {m["id"]: m for m in medicines}

            def medicine_of(item):
                stored = by_id.get(item["medicineId"])
                return stored or rules.match_medicine(item["medication"], item["dosage"], medicines)

            items.sort(key=lambda item: item["sortOrder"] or 0)
            matched = [(item, medicine_of(item)) for item in items]
            dispensed = _dispensed(conn, tenant, consultation)
            returned = _returned(conn, tenant, consultation)
            quantities, fresh = _quantities(
                conn, tenant, [(i, m) for i, m in matched if m], dispensed)
            today = datetime.now().date().isoformat()
            lines = [_line(item, medicine, quantities.get(item["id"]), dispensed, returned,
                           bool(reorder), today) for item, medicine in matched]
        sales = _sales(conn, tenant, consultation)
    _store(engine, fresh)
    return {
        "prescriptionId": prescription["id"],
        # Without lines NestJS echoes the id as it was sent.
        "consultationId": consultation.lower() if lines else consultation,
        "patientId": prescription["visitPatientId"] if lines else prescription["patientId"],
        "status": rules.status_of(lines),
        "lines": lines,
        "sales": sales,
        "openReorderRequestedAt": local_iso(reorder[0]) if reorder and reorder[0] else None,
    }


def dispensed_medications(engine, tenant: str, patient: str, limit: float) -> list:
    with engine.connect() as conn:
        if not repo.patient_linked(conn, tenant, patient):
            raise not_found("Patient not found.")
        rows = repo.dispensed_items(conn, tenant, patient, min(500, max(1, limit)))
        back = _returned_by_item(conn, tenant, [row["id"] for row in rows])
    return [{
        "saleId": row["saleId"], "saleCode": row["saleCode"], "date": str(row["date"] or "")[:10],
        "medicineName": row["medicineName"], "strength": row["strength"],
        "qty": int(row["qty"] or 0), "returnedQty": back.get(row["id"], 0),
        "substitutedForName": row["substitutedForName"],
        "consultationId": row["consultationId"], "prescriptionId": row["prescriptionId"],
        "doctorName": row["doctorName"],
    } for row in rows]
