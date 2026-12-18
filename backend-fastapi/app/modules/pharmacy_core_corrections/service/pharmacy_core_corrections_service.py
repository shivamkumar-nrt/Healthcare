"""Quarantining expired batches, and two-person corrections to a batch's number and dates."""

import re
from datetime import UTC, datetime

from app.core import pharmacy_stock as stock
from app.common.guards.auth import User
from app.common.filters.errors import bad_request, not_found
from app.core.pharmacy_common import entity, find, insert, journal, next_code, update
from app.modules.pharmacy_core_corrections.repository import pharmacy_core_corrections_repository as repo
from app.modules.pharmacy_core_corrections.entity.pharmacy_core_corrections_entity import BATCHES, CORRECTIONS, KIND


def _today() -> str:
    return str(datetime.now(UTC).date())


def _note(old, added: str) -> str:
    return " | ".join(filter(None, [old, added]))


def quarantine_run(conn, request, user: User) -> dict:
    tenant, today = user.tenant_id, _today()
    expired = repo.expired_active_batches(conn, tenant, today)
    for batch in expired:
        update(conn, BATCHES, batch, {
            "status": "Quarantined",
            "notes": _note(batch["notes"], f"Auto-quarantined on {today} (expired)")})
        stock.sync_mirror(conn, tenant, batch["medicineId"])
    if expired:
        journal(conn, request, user, "UPDATE", "pharmacy_expiry_quarantine", tenant, None,
                {"quarantined": len(expired), "on": today})
    return {"quarantined": len(expired), "batches": [b["batchNo"] for b in expired]}


def _other_managers(conn, request, user: User) -> int:
    """Other active pharmacy users who may change batches, in the working branch if one is set."""
    branch = (request.headers.get("x-active-branch-id") or "").strip()
    return repo.count_other_batch_managers(conn, user.tenant_id, user.id, branch)


def approval_rule(conn, request, user: User) -> dict:
    return {"selfApproval": _other_managers(conn, request, user) == 0}


def list_corrections(conn, tenant_id: str, query: dict) -> list:
    return [entity(r) for r in repo.list_corrections(conn, tenant_id, query)]


def _values(batch: dict) -> dict:
    return {"batchNo": batch["batchNo"],
            "expiryDate": str(batch["expiryDate"]) if batch["expiryDate"] else None,
            "mfgDate": str(batch["mfgDate"]) if batch["mfgDate"] else None}


def _day(value) -> str | None:
    day = str(value or "")[:10]
    return day if re.fullmatch(r"\d{4}-\d\d-\d\d", day, re.ASCII) else None


def _plan(was: dict, asked: dict) -> dict:
    """planBatchCorrection: the values the batch would have, or why there is nothing to do."""
    number = was["batchNo"] if "batchNo" not in asked else str(asked["batchNo"] or "").strip()
    if not number:
        raise bad_request("The batch number cannot be empty.")
    if len(number) > 120:
        raise bad_request("The batch number can be at most 120 characters.")
    expiry, made = was["expiryDate"], was["mfgDate"]
    if "expiryDate" in asked:
        expiry = _day(asked["expiryDate"])
        if not expiry:
            raise bad_request("Give the expiry as a date.")
    if "mfgDate" in asked:
        made = None if asked["mfgDate"] is None else _day(asked["mfgDate"])
        if asked["mfgDate"] is not None and not made:
            raise bad_request("Give the manufacture date as a date.")
    if made and expiry and made >= expiry:
        raise bad_request("The manufacture date has to be before the expiry date.")
    planned = {"batchNo": number, "expiryDate": expiry, "mfgDate": made}
    if planned == was:
        raise bad_request("Nothing to correct: every value is as the batch already has it.")
    return planned


def _number_free(conn, batch: dict, number: str) -> None:
    if number == batch["batchNo"]:
        return
    taken = stock.batch_by_number(conn, batch["tenantId"], batch["medicineId"], number)
    if taken and taken["id"] != batch["id"]:
        raise bad_request(f"This item already has a batch {number}. Two batches with one number"
                          " are a merge, not a correction.")


def request_correction(conn, request, user: User, dto: dict) -> dict:
    tenant = user.tenant_id
    notes = (dto.get("notes") or "").strip() or None
    if dto["reasonCode"] == "Other" and not notes:
        raise bad_request("Say what happened: a note is required when the reason is Other.")
    batch = find(conn, BATCHES, tenant, dto["batchId"], lock=True)
    if not batch:
        raise not_found("Batch not found")
    if repo.count_pending_for_batch(conn, tenant, batch["id"]):
        raise bad_request(f"A correction to batch {batch['batchNo']} is already waiting for"
                          " approval. Decide that one first.")
    was = _values(batch)
    planned = _plan(was, dto)
    _number_free(conn, batch, planned["batchNo"])
    medicine = find(conn, "pharmacy_medicines", tenant, batch["medicineId"])
    row = insert(conn, CORRECTIONS, {
        "tenantId": tenant, "code": next_code(conn, tenant, "BCR"),
        "medicineId": batch["medicineId"],
        "medicineName": medicine["name"] if medicine else "Unknown", "batchId": batch["id"],
        "oldBatchNo": was["batchNo"], "oldExpiryDate": was["expiryDate"],
        "oldMfgDate": was["mfgDate"], "newBatchNo": planned["batchNo"],
        "newExpiryDate": planned["expiryDate"], "newMfgDate": planned["mfgDate"],
        "reasonCode": dto["reasonCode"], "notes": notes, "status": "Pending",
        "requestedByUserId": user.id, "requestedAt": datetime.now()})
    created = entity(row)
    journal(conn, request, user, "CREATE", KIND, row["id"], None, created)
    if not dto.get("approveNow"):
        return created
    if _other_managers(conn, request, user) > 0:
        raise bad_request("Another pharmacy user may change batches, so this correction has to"
                          " wait for their approval.")
    return _apply(conn, request, user, row, True)


def decide(conn, request, user: User, correction_id: str, dto: dict) -> dict:
    row = find(conn, CORRECTIONS, user.tenant_id, correction_id, lock=True)
    if not row:
        raise not_found("Batch correction not found")
    if row["status"] != "Pending":
        raise bad_request(f"{row['code']} has already been {row['status'].lower()}.")
    if not dto["approve"]:
        refused = entity(update(conn, CORRECTIONS, row, {
            "status": "Rejected", "rejectionReason": (dto.get("reason") or "").strip() or None,
            "decidedByUserId": user.id, "decidedAt": datetime.now()}))
        journal(conn, request, user, "UPDATE", KIND, row["id"], None, refused)
        return refused
    own = str(row["requestedByUserId"]) == user.id
    if own and _other_managers(conn, request, user) > 0:
        raise bad_request("You asked for this correction, so another pharmacy user who may change"
                          " batches has to approve it.")
    return _apply(conn, request, user, row, own)


def _apply(conn, request, user: User, correction: dict, own: bool) -> dict:
    tenant = user.tenant_id
    batch = find(conn, BATCHES, tenant, correction["batchId"], lock=True)
    if not batch:
        raise not_found("Batch not found")
    now = _values(batch)
    asked = {"batchNo": correction["oldBatchNo"],
             "expiryDate": str(correction["oldExpiryDate"]) if correction["oldExpiryDate"] else None,
             "mfgDate": str(correction["oldMfgDate"]) if correction["oldMfgDate"] else None}
    if now != asked:
        raise bad_request(f"Batch {now['batchNo']} has changed since {correction['code']} was"
                          " asked for. Refuse it and raise a new correction.")
    _number_free(conn, batch, correction["newBatchNo"])
    expiry = correction["newExpiryDate"] or batch["expiryDate"]
    today = _today()
    expired = batch["status"] == "Active" and bool(expiry) and str(expiry) <= today
    note = f"Corrected by {correction['code']}"
    if expired:
        note += f"; quarantined on {today} as the corrected expiry has passed"
    patch = {"batchNo": correction["newBatchNo"], "expiryDate": expiry,
             "mfgDate": correction["newMfgDate"], "notes": _note(batch["notes"], note)}
    if expired:
        patch["status"] = "Quarantined"
    update(conn, BATCHES, batch, patch)
    stock.sync_mirror(conn, tenant, batch["medicineId"])
    journal(conn, request, user, "UPDATE", "medicine_batch", batch["id"], now,
            {**_values(batch), "correction": correction["code"]})
    saved = entity(update(conn, CORRECTIONS, correction, {
        "status": "Approved", "selfApproved": own, "decidedByUserId": user.id,
        "decidedAt": datetime.now()}))
    journal(conn, request, user, "UPDATE", KIND, correction["id"], None, saved)
    return saved
