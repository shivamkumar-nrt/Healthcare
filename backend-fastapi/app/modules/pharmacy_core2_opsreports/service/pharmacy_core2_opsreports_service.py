"""GRN register, supplier expiry recovery, audit trail and movement analysis."""

import json
import math
from datetime import UTC, date, datetime, timedelta

from app.core.clock import iso
from app.core.pharmacy_core2 import js
from app.core.pharmacy_values import round2
from app.common.interceptors.response import iso_utc
from app.modules.pharmacy_core2_opsreports.repository import pharmacy_core2_opsreports_repository as repo
from app.modules.pharmacy_core2_opsreports.entity.pharmacy_core2_opsreports_entity import AUDIT_IGNORED, RECOVERY_SUMS


def _today() -> str:
    return datetime.now(UTC).date().isoformat()


def period(query: dict, days: int) -> tuple[str, str]:
    to = (query.get("dateTo") or "").strip() or _today()
    start = (query.get("dateFrom") or "").strip()
    return start or (date.fromisoformat(to[:10]) - timedelta(days=days)).isoformat(), to


def _day(value) -> str | None:
    return value.isoformat() if value else None


def grn_register(conn, tenant, query) -> dict:
    start, to = period(query, 30)
    receipts = repo.goods_receipts(conn, tenant, start, to, query.get("supplierId"))
    units: dict = {}
    if receipts:
        for row in repo.receipt_unit_labels(conn, tenant, [str(r["id"]) for r in receipts]):
            units[str(row["id"])] = row["label"] if row["labels"] == 1 else None
    rows = [{
        "id": str(r["id"]), "code": r["code"], "receiptDate": _day(r["receiptDate"]),
        "supplierId": str(r["supplierId"]),
        "supplierName": r["supplier_name"] if r["supplier_name"] is not None
        else "Unknown supplier",
        "supplierInvoiceNo": r["supplierInvoiceNo"],
        "supplierInvoiceDate": _day(r["supplierInvoiceDate"]),
        "lineCount": r["lineCount"] or 0, "chargedQty": r["chargedQty"] or 0,
        "freeQty": r["freeQty"] or 0, "purchaseUnitLabel": units.get(str(r["id"])),
        "totalValue": round2(float(r["totalValue"] or 0)),
        "unmatched": not (r["supplierInvoiceNo"] or "").strip(),
    } for r in receipts]
    suppliers: dict = {}
    for row in rows:
        entry = suppliers.setdefault(row["supplierId"], {
            "supplierName": row["supplierName"], "receipts": 0, "totalValue": 0})
        entry["receipts"] += 1
        entry["totalValue"] = round2(entry["totalValue"] + row["totalValue"])
    return {
        "period": {"from": start, "to": to}, "rows": rows,
        "suppliers": sorted(({"supplierId": k, **v} for k, v in suppliers.items()),
                            key=lambda e: -e["totalValue"]),
        "totals": {
            "receipts": len(rows),
            "totalValue": round2(sum(r["totalValue"] for r in rows)),
            "chargedQty": sum(r["chargedQty"] for r in rows),
            "freeQty": sum(r["freeQty"] for r in rows),
            "unmatched": sum(1 for r in rows if r["unmatched"]),
        },
    }


def _percent(part, whole):
    return round2(part / whole * 100) if whole > 0 else 0


def _decorate(row: dict) -> dict:
    exposed = round2(row["writtenOffValue"] + row["returnedValue"])
    return {**row, "unrecoveredValue": round2(row["writtenOffValue"]),
            "recoveryPercent": _percent(row["returnedValue"], exposed),
            "settlementPercent": _percent(row["settledValue"], row["returnedValue"])}



def _loss(supplier_id, name, **amounts) -> dict:
    return {"supplierId": supplier_id, "supplierName": name, "writtenOffQty": 0,
            "writtenOffValue": 0, "returnedQty": 0, "returnedValue": 0, "settledValue": 0,
            **amounts}


def supplier_recovery(conn, tenant, query) -> dict:
    start, to = period(query, 90)
    rows = []
    for r in repo.approved_write_offs(conn, tenant, start, to):
        qty = r["quantity"] or 0
        rows.append(_loss(str(r["supplier"]) if r["supplier"] else None,
                          r["name"] if r["supplier"] else "No supplier on batch",
                          writtenOffQty=qty,
                          writtenOffValue=round2(qty * float(r["unitCost"] or 0))))
    for r in repo.purchase_returns(conn, tenant, start, to):
        rows.append(_loss(str(r["supplierId"]),
                          r["name"] if r["name"] is not None else "Unknown supplier",
                          returnedValue=round2(float(r["totalAmount"] or 0)),
                          settledValue=round2(float(r["settledAmount"] or 0))))
    merged: dict = {}
    for row in rows:
        key = row["supplierId"] or f"name:{row['supplierName']}"
        found = merged.get(key)
        if not found:
            merged[key] = dict(row)
            continue
        for field in RECOVERY_SUMS:
            total = found[field] + row[field]
            found[field] = total if field.endswith("Qty") else round2(total)
    decorated = sorted((_decorate(r) for r in merged.values()),
                       key=lambda r: -r["unrecoveredValue"])
    total = _loss(None, "All suppliers")
    for row in decorated:
        for field in RECOVERY_SUMS:
            value = total[field] + row[field]
            total[field] = value if field.endswith("Qty") else round2(value)
    return {"period": {"from": start, "to": to}, "rows": decorated, "totals": _decorate(total)}



def _comparable(value) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return js(value)
    if isinstance(value, str):
        trimmed = value.strip()
        try:
            number = float(trimmed) if trimmed and "_" not in trimmed else math.nan
        except ValueError:
            number = math.nan
        return js(number) if math.isfinite(number) else trimmed
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


def _changed(old, new) -> list:
    before, after = old or {}, new or {}
    return sorted(k for k in {*before, *after}
                  if k not in AUDIT_IGNORED and _comparable(before.get(k)) != _comparable(after.get(k)))


def audit_trail(conn, tenant, query) -> dict:
    start, to = period(query, 7)
    limit = int(min(max(query.get("limit") if query.get("limit") is not None else 200, 1), 1000))
    where = ['"tenantId" = :t', 'DATE("createdAt") BETWEEN :f AND :to',
             '"entityType" LIKE \'pharmacy%\'']
    params = {"t": tenant, "f": start, "to": to, "n": limit}
    for key in ("entityType", "actorUserId"):
        if query.get(key):
            where.append(f'"{key}" = :{key}')
            params[key] = query[key]
    logs = repo.activity_logs(conn, where, params)
    names = {}
    actors = list({str(r["actorUserId"]) for r in logs if r["actorUserId"]})
    if actors:
        for p in repo.actor_profiles(conn, actors):
            name = " ".join(x for x in (p["firstName"], p["lastName"]) if x).strip()
            names[str(p["userId"])] = name or "Unnamed user"
    rows, kinds, people = [], {}, {}
    for log in logs:
        actor = str(log["actorUserId"])
        name = names.get(actor)
        rows.append({
            "id": str(log["id"]), "at": iso_utc(log["createdAt"]), "actorUserId": actor,
            "actorName": name, "action": log["action"], "entityType": log["entityType"],
            "entityId": log["entityId"],
            "changedFields": _changed(log["oldData"], log["newData"])})
        kinds[log["entityType"]] = kinds.get(log["entityType"], 0) + 1
        entry = people.setdefault(actor, {
            "actorName": name if name is not None else "Unknown user", "count": 0})
        entry["count"] += 1
    return {
        "period": {"from": start, "to": to}, "rows": rows, "truncated": len(rows) == limit,
        "byEntityType": sorted(({"entityType": k, "count": v} for k, v in kinds.items()),
                               key=lambda e: -e["count"]),
        "byActor": sorted(({"actorUserId": k, **v} for k, v in people.items()),
                          key=lambda e: -e["count"]),
    }


def _movement_class(sold, cover, idle) -> str:
    if sold <= 0:
        return "never-sold" if idle is None else "non-moving"
    if idle is not None and idle > 90:
        return "non-moving"
    if cover is None or cover <= 30:
        return "fast"
    return "medium" if cover <= 90 else "slow"


def movement(conn, tenant, query) -> dict:
    window = int(max(1, query.get("windowDays") if query.get("windowDays") is not None else 90))
    as_of = (query.get("asOf") or "").strip() or _today()
    start = (date.fromisoformat(as_of[:10]) - timedelta(days=window)).isoformat()
    medicines = repo.active_medicines(conn, tenant)
    sold = {}
    for r in repo.units_sold(conn, tenant, f"{start} 00:00:00", f"{as_of} 23:59:59"):
        # A raw timestamp is read as local time, so its ISO day is the UTC one.
        sold[str(r["id"])] = (int(r["qty"] or 0), iso(r["last"])[:10])
    items = []
    for m in medicines:
        qty, last = sold.get(str(m["id"]), (0, None))
        on_hand = m["stockQty"] or 0
        velocity = math.floor(max(0, qty) / window * 1000 + 0.5) / 1000
        cover = math.floor(max(0, on_hand) / velocity) if velocity > 0 else None
        idle = (date.fromisoformat(as_of[:10]) - date.fromisoformat(last)).days if last else None
        items.append({
            "medicineId": str(m["id"]), "medicineName": m["name"], "soldQty": qty,
            "dailyVelocity": velocity, "daysOfCover": cover, "onHandQty": on_hand,
            "stockValue": round2(on_hand * float(m["purchasePrice"] or 0)),
            "movement": _movement_class(qty, cover, idle), "daysSinceLastSale": idle,
            "salesUnitLabel": m["salesUnitLabel"] or None,
            "purchaseUnitLabel": m["purchaseUnitLabel"] or None,
            "unitsPerPurchaseUnit": max(1, m["unitsPerPurchaseUnit"] or 1)})
    classes: dict = {}
    for row in items:
        entry = classes.setdefault(row["movement"], {"count": 0, "stockValue": 0})
        entry["count"] += 1
        entry["stockValue"] = round2(entry["stockValue"] + row["stockValue"])
    wanted = query.get("movement")
    shown = [r for r in items if r["movement"] == wanted] if wanted else items
    return {
        "period": {"from": start, "to": as_of, "windowDays": window},
        "items": sorted(shown, key=lambda r: -r["dailyVelocity"]),
        "summary": [{"movement": k, **v} for k, v in classes.items()],
    }
