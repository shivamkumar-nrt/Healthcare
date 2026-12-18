"""resolveBatchAllocations: which batches a movement draws from at one location."""

from sqlalchemy.engine import Connection

from app.core import pharmacy_stock as stock
from app.common.filters.errors import bad_request
from app.core.pharmacy_common import fetch_all, num
from app.core.pharmacy_values import locale_key


def reserved_by_batch(conn: Connection, tenant_id: str, ids: list) -> dict:
    """Units on Held or Paid reservations, per batch."""
    if not ids:
        return {}
    rows = fetch_all(
        conn, 'SELECT i."batchId", COALESCE(SUM(i.qty), 0) AS qty'
              ' FROM pharmacy_stock_reservation_items i JOIN pharmacy_stock_reservations r'
              ' ON r.id = i."reservationId" WHERE i."tenantId" = :t AND i."deletedAt" IS NULL'
              ' AND i."batchId" = ANY(CAST(:ids AS uuid[]))'
              " AND r.status::text IN ('Held', 'Paid') GROUP BY i.\"batchId\"",
        t=tenant_id, ids=ids)
    return {str(r["batchId"]): num(r["qty"]) for r in rows}


def fefo_order(batches: list[dict]) -> list[dict]:
    return sorted(batches, key=lambda b: (
        str(b["expiryDate"])[:10], b["receivedAt"].timestamp() if b["receivedAt"] else 0,
        locale_key(b["batchNo"])))


def candidates(conn: Connection, tenant_id: str, medicine_id, location: dict | None) -> list[dict]:
    batches = fetch_all(
        conn, 'SELECT * FROM pharmacy_medicine_batches WHERE "tenantId" = :t'
              ' AND "medicineId" = :m AND "deletedAt" IS NULL', t=tenant_id, m=medicine_id)
    ids = [str(b["id"]) for b in batches]
    held = stock.batch_balances(conn, tenant_id, ids, location) if location and ids else None
    reserved = {} if location else reserved_by_batch(conn, tenant_id, ids)
    for batch in batches:
        key = str(batch["id"])
        batch["available"] = held.get(key, 0) if held is not None \
            else max(0, num(batch["stockQty"]) - reserved.get(key, 0))
        batch["atLocation"] = held is None or key in held
    return fefo_order(batches)


def _line(batch: dict, qty: int) -> dict:
    return {"batchId": str(batch["id"]), "batchNo": batch["batchNo"],
            "expiryDate": str(batch["expiryDate"])[:10], "qty": qty}


def _blocked(batch: dict) -> str | None:
    if batch["status"] == "Quarantined":
        return "quarantined"
    if batch["status"] == "WrittenOff":
        return "written-off"
    return "expired" if stock.batch_expired(batch["expiryDate"]) else None


def _explicit(found: list, batch_id: str, qty: int, name: str, allow_short: bool):
    batch = next((b for b in found if str(b["id"]) == batch_id), None)
    if not batch:
        raise bad_request(f"Selected batch does not belong to {name}.")
    reason = _blocked(batch)
    if reason:
        raise bad_request({
            "quarantined": f"Batch of {name} is quarantined and cannot be dispensed.",
            "written-off": f"Batch of {name} has been written off and cannot be dispensed.",
            "expired": f"Expired medicine cannot be sold or dispensed: {name}."}[reason])
    if batch["available"] < qty and not (allow_short and batch["atLocation"]):
        raise bad_request(f"Insufficient stock for medicine {name} in the selected batch "
                          f"({int(batch['available'])} available, {qty} requested).")
    earlier = sum(1 for b in found if not _blocked(b) and b["status"] == "Active"
                  and b["available"] > 0 and str(b["id"]) != batch_id
                  and str(b["expiryDate"])[:10] < str(batch["expiryDate"])[:10])
    return batch, earlier


def resolve(conn: Connection, tenant_id: str, medicine: dict, line: dict,
            location: dict | None, allow_short: bool = False) -> dict:
    """line: qty, batchId, fefoOverrideReason, fefoOverrideNote."""
    name = medicine["name"]
    qty = int(line["qty"])
    if qty <= 0:
        raise bad_request(f"Quantity for {name} must be greater than zero.")
    found = candidates(conn, tenant_id, medicine["id"], location)
    if not found:
        raise bad_request(f"{name} has no batches on record. Receive stock before dispensing.")
    if line.get("batchId"):
        batch, earlier = _explicit(found, str(line["batchId"]), qty, name, allow_short)
        if earlier and not line.get("fefoOverrideReason"):
            raise bad_request(
                f"Dispensing {name} from batch {batch['batchNo']} skips {earlier} batch(es) "
                "expiring sooner. Select an override reason to continue.")
        note = (line.get("fefoOverrideNote") or "").strip() or None
        return {"allocations": [_line(batch, qty)], "skippedEarlier": earlier,
                "overrideReason": line.get("fefoOverrideReason") if earlier else None,
                "overrideNote": note if earlier else None}

    taken, skipped, remaining = [], [], qty
    for batch in found:
        reason = _blocked(batch) or ("empty" if batch["available"] <= 0 else None)
        if reason:
            skipped.append((batch["batchNo"], reason))
            continue
        take = min(remaining, int(batch["available"]))
        if take > 0:
            taken.append(_line(batch, take))
            remaining -= take
    if remaining > 0 and allow_short:
        if taken:
            taken[-1]["qty"] += remaining
            remaining = 0
        else:
            spare = next((b for b in found if b["status"] == "Active" and b["atLocation"]
                          and not stock.batch_expired(b["expiryDate"])), None)
            if spare:
                taken, remaining = [_line(spare, remaining)], 0
    if remaining > 0:
        message = (f"Insufficient stock for medicine {name} "
                   f"({qty - remaining} available, {qty} requested).")
        detail = ", ".join(f"{n} ({why})" for n, why in skipped if why != "empty")
        if detail:
            message += f" Unavailable batches: {detail}."
        raise bad_request(message)
    return {"allocations": taken, "skippedEarlier": 0, "overrideReason": None,
            "overrideNote": None}
