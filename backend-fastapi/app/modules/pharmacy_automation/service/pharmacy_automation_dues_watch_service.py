"""runDuesWatch + buildDuesDigest of pharmacy.alert-digests.ts: who owes the pharmacy, and which
supplier bills fall due. The run note is counts only."""

from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.engine import Engine

from app.core import pharmacy_notices
from app.modules.pharmacy_automation.service import pharmacy_automation_digests_service as digests

HEADLINE_SIZE = 8
EVENT = "pharmacy_dues_outstanding"


def round2(value) -> float:
    return float(Decimal(repr(float(value))).quantize(Decimal("0.01"), ROUND_HALF_UP))


def money(value) -> str:
    return "₹" + pharmacy_notices.en_in(round2(value or 0))


def build_digest(customer_rows: list, supplier_rows: list, settings: dict, as_of: str) -> dict:
    rule = settings["customerDues"]
    customers = []
    if rule["enabled"]:
        customers = sorted(
            (r for r in customer_rows if r["outstanding"] > 0
             and r["outstanding"] >= rule["minOutstanding"] and r["oldestDays"] >= rule["minAgeDays"]),
            key=lambda r: (-r["oldestDays"], -r["outstanding"], r["customerName"].casefold()))
    rule = settings["supplierDues"]
    suppliers = []
    if rule["enabled"]:
        for row in supplier_rows:
            overdue = due_soon = 0.0
            soonest = None
            for bill in row["bills"]:
                amount, days = float(bill["outstanding"]), bill["daysToDue"]
                if not amount > 0 or days is None:
                    continue
                late = days < 0
                if late and not rule["includeOverdue"]:
                    continue
                if not late and days > rule["dueWithinDays"]:
                    continue
                if late:
                    overdue += amount
                else:
                    due_soon += amount
                if soonest is None or days < soonest:
                    soonest = days
            entry = {"supplierName": row["supplierName"], "overdue": round2(overdue),
                     "dueSoon": round2(due_soon), "soonestDays": soonest}
            if entry["overdue"] > 0 or entry["dueSoon"] > 0:
                suppliers.append(entry)
        suppliers.sort(key=lambda r: (2 ** 53 if r["soonestDays"] is None else r["soonestDays"],
                                      r["supplierName"].casefold()))
    return {
        "asOf": as_of,
        "customers": {"included": settings["customerDues"]["enabled"], "count": len(customers),
                      "total": round2(sum(r["outstanding"] for r in customers)),
                      "headline": customers[:HEADLINE_SIZE]},
        "suppliers": {"included": rule["enabled"], "count": len(suppliers),
                      "overdueTotal": round2(sum(r["overdue"] for r in suppliers)),
                      "dueSoonTotal": round2(sum(r["dueSoon"] for r in suppliers)),
                      "headline": suppliers[:HEADLINE_SIZE]}}


def is_worth_sending(digest: dict) -> bool:
    return digest["customers"]["count"] > 0 or digest["suppliers"]["count"] > 0


def _due_when(days) -> str:
    if days is None:
        return ""
    if days < 0:
        return f", {-days} day(s) overdue"
    return ", due today" if days == 0 else f", due in {days} day(s)"


def build_message(digest: dict, settings: dict) -> tuple[str, str]:
    parts = []
    if digest["customers"]["count"] > 0:
        parts.append(f"{digest['customers']['count']} customer due(s)")
    if digest["suppliers"]["count"] > 0:
        parts.append(f"{digest['suppliers']['count']} supplier(s) to pay")
    lines = [f"Dues as of {digest['asOf']}"]
    customers, suppliers = digest["customers"], digest["suppliers"]
    if customers["count"] > 0:
        rule = settings["customerDues"]
        lines += ["", f"Customers owing {money(rule['minOutstanding'])}+ for {rule['minAgeDays']}+"
                      f" day(s): {customers['count']}, {money(customers['total'])} in all"]
        lines += [f"• {r['customerName']} — {money(r['outstanding'])}, oldest {r['oldestDays']}"
                  " day(s)" for r in customers["headline"]]
    if suppliers["count"] > 0:
        rule = settings["supplierDues"]
        scope = (f"overdue or due within {rule['dueWithinDays']} day(s)" if rule["includeOverdue"]
                 else f"due within {rule['dueWithinDays']} day(s)")
        overdue = (f" ({money(suppliers['overdueTotal'])} overdue)"
                   if suppliers["overdueTotal"] > 0 else "")
        lines += ["", f"Supplier bills {scope}: "
                      f"{money(suppliers['overdueTotal'] + suppliers['dueSoonTotal'])}{overdue}"]
        lines += [f"• {r['supplierName']} — {money(r['overdue'] + r['dueSoon'])}"
                  f"{_due_when(r['soonestDays'])}" for r in suppliers["headline"]]
    return f"Dues: {', '.join(parts) or 'nothing due'}", "\n".join(lines)


def run_dues_watch(engine: Engine, tenant: str, today: str, settings: dict):
    from app.modules.pharmacy_core2_payables.service.pharmacy_core2_payables_service import due_schedule
    from app.modules.pharmacy_orders_reports.service.pharmacy_orders_reports_service import patient_credit
    credit = schedule = None
    with engine.connect() as conn:
        if settings["customerDues"]["enabled"]:
            credit = patient_credit(conn, tenant, {
                "asOf": today, "minOutstanding": settings["customerDues"]["minOutstanding"]})
        if settings["supplierDues"]["enabled"]:
            schedule = due_schedule(conn, tenant, {
                "asOfDate": today, "withinDays": max(1, settings["supplierDues"]["dueWithinDays"])})
    digest = build_digest(
        [{"customerName": r["customerName"], "outstanding": float(r["outstanding"] or 0),
          "oldestDays": float(r["oldestDays"] or 0), "billCount": float(r["billCount"] or 0)}
         for r in (credit or {}).get("rows", [])],
        [{"supplierName": s["supplierName"],
          "bills": [{"outstanding": float(b["outstanding"] or 0), "daysToDue": b["daysToDue"]}
                    for b in s["bills"]]} for s in (schedule or {}).get("suppliers", [])],
        settings, today)
    if not is_worth_sending(digest):
        return "No dues past the thresholds — digest suppressed.", 0
    title, message = build_message(digest, settings)
    digests.notify_staff(engine, tenant, EVENT, title, message, f"{tenant}:{today}", "dues")
    count_c, count_s = digest["customers"]["count"], digest["suppliers"]["count"]
    return (f"Dues digest sent — {count_c} customer(s), {count_s} supplier(s).", count_c + count_s)
