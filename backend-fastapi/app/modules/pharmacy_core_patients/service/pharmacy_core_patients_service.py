"""Who received a batch; what a patient has prepaid, in packages and in the wallet."""

from sqlalchemy.engine import Connection

from app.core.pharmacy_common import entity, num
from app.common.filters.errors import bad_request, not_found
from app.modules.pharmacy_core_patients.repository import pharmacy_core_patients_repository as repo


def trace(conn: Connection, tenant_id: str, query: dict) -> dict:
    if not query.get("batchNo") and not query.get("batchId"):
        raise bad_request("Provide a batch number or batch id to trace.")
    column, value = (("id", query["batchId"]) if query.get("batchId")
                     else ('"batchNo"', query["batchNo"]))
    batches = repo.batches_by(conn, tenant_id, column, value)
    if not batches:
        raise not_found("No batch found for that number.")
    ids = [str(b["id"]) for b in batches]
    lines = repo.sale_lines(conn, tenant_id, ids)
    used = repo.consumptions(conn, tenant_id, ids)
    shown = []
    for batch in batches:
        medicine = repo.related(conn, "pharmacy_medicines", batch["medicineId"]) or {}
        supplier = repo.related(conn, "pharmacy_suppliers", batch["supplierId"]) or {}
        row = entity(batch)
        shown.append({
            "batchId": row["id"], "batchNo": batch["batchNo"],
            "medicineName": medicine.get("name"), "expiryDate": row["expiryDate"],
            "status": batch["status"], "supplierName": supplier.get("name"),
            "supplierInvoiceNo": batch["supplierInvoiceNo"], "receivedAt": row["receivedAt"],
            "onHandQty": batch["stockQty"],
            "salesUnitLabel": medicine.get("salesUnitLabel") or None,
            "purchaseUnitLabel": medicine.get("purchaseUnitLabel") or None,
            "unitsPerPurchaseUnit": max(1, num(medicine.get("unitsPerPurchaseUnit")) or 1)})
    patients = []
    for line in lines:
        row = entity(line)
        patients.append({
            "saleId": row["saleId"],
            "invoiceNumber": line["code"] if line["invoiceNumber"] is None
            else line["invoiceNumber"],
            "soldOn": row["invoiceDate"], "patientId": row["patientId"],
            "patientName": line["customerName"], "mobile": line["customerMobile"],
            "qty": line["qty"]})
    internal = []
    for item in used:
        row = entity(item)
        internal.append({
            "consumptionId": row["id"], "departmentStore": item["storeName"],
            "procedureRecordId": row["procedureRecordId"], "qty": item["qty"],
            "consumedAt": row["consumedAt"]})
    return {
        "batches": shown, "patients": patients, "internalUse": internal,
        "summary": {"dispensedToPatients": sum(x["qty"] for x in lines),
                    "consumedInternally": sum(x["qty"] for x in used),
                    "stillOnHand": sum(b["stockQty"] for b in batches)}}


def entitlements(conn: Connection, tenant_id: str, patient_id: str) -> list:
    rows = repo.entitlements_for_patient(conn, tenant_id, patient_id)
    return [{
        "id": str(r["id"]), "patientPackageId": str(r["patientPackageId"]),
        "packageName": r["packageName"], "medicineId": str(r["medicineId"]),
        "medicineName": "Unknown item" if r["medicineName"] is None else r["medicineName"],
        "includedQty": r["includedQty"], "claimedQty": r["claimedQty"],
        "remainingQty": r["includedQty"] - r["claimedQty"]}
        for r in rows if r["includedQty"] - r["claimedQty"] > 0]


def add_entitlement(conn: Connection, tenant_id: str, dto: dict) -> dict:
    existing = repo.find_entitlement(conn, tenant_id, dto["patientPackageId"], dto["medicineId"])
    included = int(dto["includedQty"])
    claimed = existing["claimedQty"] if existing else 0
    if included < claimed:
        raise bad_request(f"{claimed} unit(s) have already been taken from this package; it cannot"
                          " be reduced below that.")
    values = {"includedQty": included, "notes": (dto.get("notes") or "").strip() or None}
    if existing:
        return entity(repo.update_entitlement(conn, existing, values))
    return entity(repo.insert_entitlement(conn, {
        "tenantId": tenant_id, "patientPackageId": dto["patientPackageId"],
        "medicineId": dto["medicineId"], "claimedQty": 0, **values}))


def wallet(conn: Connection, tenant_id: str, patient_id: str) -> dict:
    entries = repo.wallet_entries(conn, tenant_id, patient_id)
    balance = repo.wallet_balance(conn, tenant_id, patient_id)
    return {"balance": num(balance), "entries": [entity(e) for e in entries]}
