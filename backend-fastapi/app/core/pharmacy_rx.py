"""How far a prescription has got at the counter, inside the caller's transaction.

The same reading as app.modules.prescription_fulfilment (computeForPrescriptions), but on the
caller's connection and for any prescription, so a bill, a return or the queue can use it.
"""

from datetime import datetime

from sqlalchemy.engine import Connection

from app.core import pharmacy_pos_view as view
from app.core.pharmacy_common import fetch_one
from app.modules.prescription_fulfilment.service import prescription_fulfilment_rules_service as rules
from app.modules.prescription_fulfilment.service import prescription_fulfilment_service as fulfilment_view

MEDICINE_COLUMNS = ('id, code, name, "genericName", strength, "salesUnitLabel",'
                    ' "purchaseUnitLabel", "unitsPerPurchaseUnit", "packSize", composition,'
                    ' "therapeuticClass"')


def today() -> str:
    return datetime.now().date().isoformat()


def active_medicines(conn: Connection, tenant: str) -> list:
    """Rows keyed as the fulfilment reading wants them (ids as text)."""
    return fulfilment_view._rows(
        conn, f'SELECT {MEDICINE_COLUMNS} FROM pharmacy_medicines WHERE "tenantId" = :t'
              ' AND "isActive" AND "deletedAt" IS NULL', {"t": tenant})


def prescription_items(conn: Connection, prescription_id) -> list:
    items = fulfilment_view._rows(
        conn, 'SELECT * FROM appointment_prescription_items WHERE "prescriptionId" = :p'
              ' AND "deletedAt" IS NULL', {"p": prescription_id})
    items.sort(key=lambda item: item["sortOrder"] or 0)
    return items


def compute(conn: Connection, tenant: str, prescription: dict, patient_id, items: list,
            medicines: list, refill_requested: bool = False, on_day: str | None = None,
            fresh: list | None = None) -> dict | None:
    """One prescription's fulfilment, as the pharmacy at `tenant` has served it."""
    if not items:
        return None
    consultation = str(prescription["appointmentId"])
    by_id = {m["id"]: m for m in medicines}

    def medicine_of(item):
        stored = by_id.get(item["medicineId"])
        return stored or rules.match_medicine(item["medication"], item["dosage"], medicines)

    matched = [(item, medicine_of(item)) for item in items]
    dispensed = fulfilment_view._dispensed(conn, tenant, consultation)
    returned = fulfilment_view._returned(conn, tenant, consultation)
    quantities, read = fulfilment_view._quantities(
        conn, tenant, [(i, m) for i, m in matched if m], dispensed)
    if fresh is not None:
        fresh.extend(read)
    day = on_day or today()
    lines = [fulfilment_view._line(item, medicine, quantities.get(item["id"]), dispensed, returned,
                                   refill_requested, day) for item, medicine in matched]
    return {"prescriptionId": str(prescription["id"]), "consultationId": consultation,
            "patientId": str(patient_id), "status": rules.status_of(lines), "lines": lines}


def sync_after_dispense(conn: Connection, tenant: str, consultation_id, user_id) -> None:
    """syncPrescriptionAfterDispense: bring the visit's status in line, close a filled refill."""
    from sqlalchemy import text
    source = view.prescription_source(conn, tenant)
    rx_tenant = source["tenantId"]
    prescription = fetch_one(
        conn, 'SELECT p.*, a."patientId" AS "visitPatientId", a."prescriptionStatus" AS "current"'
              ' FROM appointment_prescriptions p JOIN appointments a ON a.id = p."appointmentId"'
              ' AND a."deletedAt" IS NULL WHERE p."tenantId" = :t AND p."appointmentId" = :c'
              ' AND p."deletedAt" IS NULL LIMIT 1', t=rx_tenant, c=consultation_id)
    if not prescription:
        return
    current = prescription["current"]
    if current not in ("prescribed", "dispensed"):
        return
    items = prescription_items(conn, prescription["id"])
    found = compute(conn, tenant, prescription, prescription["visitPatientId"], items,
                    active_medicines(conn, tenant))
    if not found:
        return
    following = "dispensed" if found["status"] == "Dispensed" else "prescribed"
    if following != current and (rx_tenant == tenant or following == "dispensed"):
        conn.execute(text('UPDATE appointments SET "prescriptionStatus" = :next,'
                          ' "updatedAt" = now() WHERE id = :id AND "tenantId" = :t'
                          ' AND "prescriptionStatus" = :current'),
                     {"next": following, "id": consultation_id, "t": rx_tenant,
                      "current": current})
    if found["status"] != "Dispensed":
        return
    conn.execute(text('UPDATE prescription_reorder_requests SET status = \'Dispensed\','
                      ' "handledAt" = now(), "handledByUserId" = :u, "updatedAt" = now()'
                      ' WHERE "tenantId" = :t AND "prescriptionId" = :p AND status = \'Pending\''
                      ' AND "deletedAt" IS NULL'),
                 {"u": user_id, "t": rx_tenant, "p": found["prescriptionId"]})
