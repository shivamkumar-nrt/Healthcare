"""runTransitWatch + buildTransitDigest of pharmacy.alert-digests.ts: stock that left one
counter and has not reached the next."""

from datetime import UTC, datetime

from sqlalchemy.engine import Engine

from app.modules.pharmacy_automation.service import pharmacy_automation_digests_service as digests

HEADLINE_SIZE = 8
EVENT = "pharmacy_transfer_overdue"


def days_in_transit(dispatched_at, now: datetime):
    """Whole days since dispatch, floored at zero; None when dispatch was never stamped."""
    if not dispatched_at:
        return None
    try:
        at = (dispatched_at if isinstance(dispatched_at, datetime)
              else datetime.fromisoformat(str(dispatched_at).replace("Z", "+00:00")))
    except ValueError:
        return None
    if at.tzinfo is None:
        at = at.replace(tzinfo=UTC)
    return max(0, int((now - at).total_seconds() // 86400))


def _n(value) -> str:
    number = float(value or 0)
    return str(int(number)) if number == int(number) else repr(number)


def build_digest(rows: list, settings: dict, now: datetime, as_of: str) -> dict:
    rule = settings["transitOverdue"]
    if not rule["enabled"]:
        return {"asOf": as_of, "count": 0, "undatedCount": 0, "headline": []}
    stale = [{**r, "daysInTransit": days_in_transit(r["dispatchedAt"], now)} for r in rows]
    # Undated is included: a transfer with no dispatch time is the one whose lateness nobody sees.
    stale = [r for r in stale if r["daysInTransit"] is None or r["daysInTransit"] >= rule["olderThanDays"]]
    stale.sort(key=lambda r: (-(2 ** 53 if r["daysInTransit"] is None else r["daysInTransit"]),
                              r["code"] or ""))
    return {"asOf": as_of, "count": len(stale),
            "undatedCount": sum(1 for r in stale if r["daysInTransit"] is None),
            "headline": stale[:HEADLINE_SIZE]}


def is_worth_sending(digest: dict) -> bool:
    return digest["count"] > 0


def build_message(digest: dict, settings: dict) -> tuple[str, str]:
    undated = f" ({digest['undatedCount']} with no dispatch date)" if digest["undatedCount"] else ""
    lines = [f"Stock transfers in transit {settings['transitOverdue']['olderThanDays']}+ day(s)"
             f" as of {digest['asOf']}: {digest['count']}{undated}"]
    for r in digest["headline"]:
        age = ("no dispatch date" if r["daysInTransit"] is None
               else f"{r['daysInTransit']} day(s) on the road")
        lines.append(f"• {r['code']} — {r['medicineName']} × {_n(r['quantity'])}, "
                     f"{r['fromName'] or 'Unknown'} → {r['toName'] or 'Unknown'}, {age}")
    lines += ["", "Receive them at the destination counter, or record the shortfall."]
    return f"Transfers overdue: {digest['count']} still in transit", "\n".join(lines)


def run_transit_watch(engine: Engine, tenant: str, today: str, settings: dict, now: datetime):
    from app.modules.pharmacy_orders_stock.service.pharmacy_orders_stock_transfers_service import in_transit
    with engine.connect() as conn:
        transfers = in_transit(conn, tenant, {})
    digest = build_digest(
        [{"code": t["code"], "medicineName": (t.get("medicine") or {}).get("name") or "Unknown item",
          "quantity": t["quantity"],
          "fromName": (t.get("sourcePharmacy") or {}).get("name")
          or (t.get("sourceWarehouse") or {}).get("name"),
          "toName": (t.get("destinationPharmacy") or {}).get("name"),
          "dispatchedAt": t["dispatchedAt"]} for t in transfers], settings, now, today)
    if not is_worth_sending(digest):
        return "Nothing in transit past the threshold.", 0
    title, message = build_message(digest, settings)
    digests.notify_staff(engine, tenant, EVENT, title, message, f"{tenant}:{today}", "transit")
    return f"Transit digest sent for {digest['count']} transfer(s).", digest["count"]
