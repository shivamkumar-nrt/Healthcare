"""runStockWatch (§3.3, §8.2): what is running out and what the money is stuck in, in one
digest to the stock staff (event pharmacy_low_stock)."""

from sqlalchemy.engine import Engine

from app.core import pharmacy_notices
from app.core.pharmacy_values import locale_key
from app.modules.pharmacy_automation.service.pharmacy_automation_digest_notify_service import js_number, notify_staff
from app.modules.pharmacy_core2_opsreports.service import pharmacy_core2_opsreports_service as movement_report
from app.modules.pharmacy_orders_purchase.service import pharmacy_orders_purchase_reorder_service as reorder

_RANK = {"critical": 0, "due": 1, "watch": 2}


def build_stock_watch_digest(below_reorder: list, non_moving: list, as_of: str) -> dict:
    below = sorted(below_reorder, key=lambda r: (_RANK[r["urgency"]], r["onHandQty"],
                                                 locale_key(r["medicineName"])))
    idle = sorted(non_moving, key=lambda r: -r["stockValue"])
    return {"asOf": as_of, "criticalCount": sum(1 for r in below if r["urgency"] == "critical"),
            "belowReorderCount": len(below), "nonMovingCount": len(idle),
            "nonMovingValue": round(sum(float(r["stockValue"] or 0) for r in idle) * 100) / 100,
            "headlineShortages": below[:8], "headlineDeadStock": idle[:8]}


def stock_watch_is_worth_sending(digest: dict) -> bool:
    return digest["belowReorderCount"] > 0 or digest["nonMovingCount"] > 0


def build_stock_watch_message(digest: dict) -> str:
    en = pharmacy_notices.en_in
    lines = [f"Stock watch as of {digest['asOf']}",
             f"{digest['belowReorderCount']} item(s) at or below reorder level"
             + (f" — {digest['criticalCount']} critical" if digest["criticalCount"] > 0 else ""),
             f"{digest['nonMovingCount']} item(s) not moving, ₹{en(digest['nonMovingValue'])}"
             " tied up"]
    if digest["headlineShortages"]:
        lines += ["", "Running out:"]
        lines += [f"• {r['medicineName']} — {js_number(r['onHandQty'])} left, reorder at"
                  f" {js_number(r['reorderLevel'])} ({r['urgency']})"
                  for r in digest["headlineShortages"]]
    if digest["headlineDeadStock"]:
        lines += ["", "Sitting still:"]
        for r in digest["headlineDeadStock"]:
            sold = (", never sold" if r["daysSinceLastSale"] is None
                    else f", last sold {r['daysSinceLastSale']} day(s) ago")
            lines.append(f"• {r['medicineName']} — ₹{en(r['stockValue'])}{sold}")
    return "\n".join(lines)


def run_stock_watch(engine: Engine, tenant: str, today: str):
    with engine.connect() as conn:
        suggestions = reorder.suggestions(conn, tenant, {})["suggestions"]
        items = movement_report.movement(conn, tenant, {"windowDays": 90})["items"]
    digest = build_stock_watch_digest(
        [{"medicineName": r["medicineName"], "onHandQty": r["onHandQty"],
          "reorderLevel": r["reorderLevel"], "urgency": r["urgency"]} for r in suggestions],
        [{"medicineName": r["medicineName"], "stockValue": r["stockValue"],
          "daysSinceLastSale": r["daysSinceLastSale"]}
         for r in items if r["movement"] in ("non-moving", "never-sold")], today)
    if not stock_watch_is_worth_sending(digest):
        return "Nothing below reorder level and nothing sitting still.", 0
    notify_staff(
        engine, tenant, "pharmacy_low_stock",
        f"Stock watch: {digest['belowReorderCount']} running out,"
        f" {digest['nonMovingCount']} not moving", build_stock_watch_message(digest),
        f"{tenant}:{today}", "stock")
    return (f"Stock watch sent — {digest['belowReorderCount']} short,"
            f" {digest['nonMovingCount']} idle.",
            digest["belowReorderCount"] + digest["nonMovingCount"])
