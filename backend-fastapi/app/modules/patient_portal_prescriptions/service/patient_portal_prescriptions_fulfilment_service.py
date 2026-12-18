"""The pharmacy's reading of a signed prescription: its dispense status and whether a reorder can be filled.

Port of PrescriptionFulfilmentService.getStatusByPrescription / getReorderEligibility. Every line is
worked out by the same rules as the consultation view (prescription_fulfilment.service).
"""

from datetime import datetime

from sqlalchemy.engine import Connection, Engine

from app.core.jsnum import local_iso
from app.modules.patient_portal_prescriptions.repository import patient_portal_prescriptions_repository as repo
from app.modules.prescription_fulfilment.repository import prescription_fulfilment_repository as fulfilment_repo
from app.modules.prescription_fulfilment.service import prescription_fulfilment_service as base
from app.modules.prescription_fulfilment.service import prescription_fulfilment_rules_service as rules

def _compute(conn: Connection, tenant: str, prescriptions: list[dict], refill_open: bool,
             fresh: list) -> dict:
    """prescription id -> {"status", "lines"}; one without an appointment or lines has none."""
    ids = [p["id"] for p in prescriptions]
    items = repo.items_of_prescriptions(conn, ids)
    by_prescription: dict = {}
    for item in items:
        by_prescription.setdefault(item["prescriptionId"], []).append(item)
    usable = [p for p in prescriptions if by_prescription.get(p["id"])]
    if not usable:
        return {}
    medicines = fulfilment_repo.active_medicines(conn, tenant)
    by_id = {m["id"]: m for m in medicines}
    today = datetime.now().date().isoformat()
    result: dict = {}
    for prescription in usable:
        consultation = prescription["appointmentId"]
        dispensed = base._dispensed(conn, tenant, consultation)
        returned = base._returned(conn, tenant, consultation)
        rows = sorted(by_prescription[prescription["id"]], key=lambda item: item["sortOrder"] or 0)

        def medicine_of(item):
            return by_id.get(item["medicineId"]) or rules.match_medicine(
                item["medication"], item["dosage"], medicines)

        matched = [(item, medicine_of(item)) for item in rows]
        quantities, added = base._quantities(
            conn, tenant, [(i, m) for i, m in matched if m], dispensed)
        fresh.extend(added)
        lines = [base._line(item, medicine, quantities.get(item["id"]), dispensed, returned,
                            refill_open, today) for item, medicine in matched]
        result[prescription["id"]] = {"status": rules.status_of(lines), "lines": lines}
    return result


def _prescriptions(conn: Connection, tenant: str, ids: list[str]) -> list[dict]:
    return repo.prescription_appointments(conn, tenant, ids)


def _by_tenant(rows: list[dict]) -> dict:
    grouped: dict = {}
    for row in rows:
        grouped.setdefault(row["tenant"], []).append(row["id"])
    return grouped


def status_by_prescription(engine: Engine, rows: list[dict]) -> dict:
    """id -> {"status", "refillRequestedAt"}. `rows` carry "id" and "tenant"."""
    result: dict = {}
    fresh: list = []
    with engine.connect() as conn:
        for tenant, ids in _by_tenant(rows).items():
            pending = {}
            for reorder in repo.pending_reorders(conn, tenant, ids):
                if reorder[0] not in pending and reorder[1]:
                    pending[reorder[0]] = local_iso(reorder[1])
            found = _compute(conn, tenant, _prescriptions(conn, tenant, ids), False, fresh)
            for key, value in found.items():
                result[key] = {"status": value["status"], "refillRequestedAt": pending.get(key)}
    base._store(engine, fresh)
    return result


def reorder_eligibility(engine: Engine, rows: list[dict]) -> dict:
    """id -> whether a line still has something to dispense; unreadable ones are absent."""
    result: dict = {}
    fresh: list = []
    with engine.connect() as conn:
        for tenant, ids in _by_tenant(rows).items():
            found = _compute(conn, tenant, _prescriptions(conn, tenant, ids), True, fresh)
            for key, value in found.items():
                result[key] = any(line["pendingQty"] > 0 for line in value["lines"])
    base._store(engine, fresh)
    return result
