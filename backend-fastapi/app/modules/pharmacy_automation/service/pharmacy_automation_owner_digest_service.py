"""runOwnerDigest (§14.4): what the owner reads after the shutters are down, one block per
branch with activity (event pharmacy_owner_digest)."""

from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.engine import Engine

from app.core.pharmacy_values import day
from app.modules.pharmacy_automation.repository import pharmacy_automation_repository as repo
from app.modules.pharmacy_automation.service.pharmacy_automation_digest_notify_service import js_number, notify_staff


def money(value) -> str:
    """₹ + toLocaleString('en-IN', two fixed decimals)."""
    amount = float(value or 0)
    shown = Decimal(repr(abs(amount))).quantize(Decimal("0.01"), ROUND_HALF_UP)
    whole, _, cents = f"{shown}".partition(".")
    head, tail, groups = whole[:-3], whole[-3:], []
    while len(head) > 2:
        groups.insert(0, head[-2:])
        head = head[:-2]
    if head:
        groups.insert(0, head)
    sign = "-" if amount < 0 and shown != 0 else ""
    return f"₹{sign}{','.join([*groups, tail])}.{cents}"


def build_owner_digest_message(d: dict) -> str:
    count = d["saleCount"]
    lines = [f"{d['branchName']} — {d['date']}",
             f"Sales: {money(d['salesTotal'])} across {count} bill{'' if count == 1 else 's'}"]
    if d["byPaymentMode"]:
        lines.append("By mode: " + ", ".join(f"{e['mode']} {money(e['amount'])}"
                                             for e in d["byPaymentMode"]))
    lines.append(f"Cash in hand: {money(d['cashInHand'])}")
    if d["topItems"]:
        lines.append("Top items: " + ", ".join(f"{i['name']} ({js_number(i['qty'])})"
                                               for i in d["topItems"]))
    if d["stockOutCount"] > 0:
        lines.append(f"Stock-outs: {d['stockOutCount']} item(s) at zero")
    if d["nearExpiryValue"] > 0:
        lines.append(f"Near-expiry value at risk: {money(d['nearExpiryValue'])}")
    if d["pendingIndentCount"] > 0:
        lines.append(f"Pending indents: {d['pendingIndentCount']}")
    if d["unreconciledPayments"] > 0:
        lines.append(f"Unreconciled payments: {money(d['unreconciledPayments'])}")
    return "\n".join(lines)


def build_owner_daily_digest(engine: Engine, tenant: str, date_: str) -> list[dict]:
    with engine.connect() as conn:
        sales = repo.day_sales(conn, tenant, date_)
        tenders = repo.day_tenders(conn, tenant, date_)
        if not sales and not tenders:
            return []
        ids = [str(s["id"]) for s in sales]
        paid_ids = {str(r["saleId"]) for r in repo.sales_with_payments(conn, tenant, ids)
                    } if ids else set()
        items = repo.sale_items(conn, ids) if ids else []
        horizon = (day(date_[:10]) + timedelta(days=180)).isoformat()
        near = repo.near_expiry_value(conn, tenant, date_, horizon)
        stock_outs = repo.stock_out_count(conn, tenant)["n"]
        indents = repo.pending_indent_count(conn, tenant)["n"]
    tender_by_branch: dict = {}
    for row in tenders:
        tender_by_branch.setdefault(row["branchName"] or "Pharmacy", []).append(
            (row["method"], float(row["amount"] or 0)))
    by_branch: dict = {}
    sale_branch = {}
    for sale in sales:
        key = sale["branchName"] or "Pharmacy"
        sale_branch[str(sale["id"])] = key
        by_branch.setdefault(key, []).append(sale)
        if str(sale["id"]) not in paid_ids:
            tender_by_branch.setdefault(key, []).append(
                (sale["method"], float(sale["paidAmount"] or 0)))
    for key in tender_by_branch:
        by_branch.setdefault(key, [])
    near_value = float(near["v"] or 0)
    digests = []
    for branch, branch_sales in by_branch.items():
        modes: dict = {}
        cash = 0.0
        for mode, amount in tender_by_branch.get(branch, []):
            modes[mode] = modes.get(mode, 0) + amount
            if mode == "Cash":
                cash += amount
        totals: dict = {}
        for item in items:
            if sale_branch.get(str(item["saleId"])) != branch:
                continue
            entry = totals.setdefault(item["medicineName"] or "Unknown item",
                                      {"qty": 0.0, "amount": 0.0})
            entry["qty"] += float(item["qty"] or 0)
            entry["amount"] += float(item["totalAmount"] or 0)
        top = sorted(({"name": n, **v} for n, v in totals.items()),
                     key=lambda e: -e["amount"])[:5]
        digests.append({
            "date": date_, "branchName": branch,
            "salesTotal": sum(float(s["totalAmount"] or 0) for s in branch_sales),
            "saleCount": len(branch_sales),
            "byPaymentMode": [{"mode": m, "amount": a} for m, a in modes.items()],
            "cashInHand": cash, "topItems": top, "stockOutCount": int(stock_outs),
            "nearExpiryValue": near_value, "pendingIndentCount": int(indents),
            "unreconciledPayments": sum(float(s["dueAmount"] or 0) for s in branch_sales)})
    return digests


def run_owner_digest(engine: Engine, tenant: str, today: str):
    summaries = build_owner_daily_digest(engine, tenant, today)
    if not summaries:
        return "No branch activity to report.", 0
    notify_staff(engine, tenant, "pharmacy_owner_digest", f"Pharmacy day-end — {today}",
                 "\n\n".join(build_owner_digest_message(s) for s in summaries),
                 f"{tenant}:{today}", "owner")
    return f"Day-end digest sent for {len(summaries)} branch(es).", len(summaries)
