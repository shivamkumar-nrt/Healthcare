"""getDashboard: the billing page's cards and charts."""

import math
from datetime import UTC, datetime, timedelta

from app.modules.billing.repository import billing_dashboard_repository as repo
from app.modules.billing.service import billing_common_service as common
from app.modules.billing.service.billing_service import _scope
from app.modules.billing.service.billing_common_service import amount, fixed


def _ago(moment: datetime) -> str:
    minutes = int(max((datetime.now(UTC) - moment).total_seconds(), 0) // 60)
    if minutes < 1:
        return "Just now"
    if minutes < 60:
        return f"{minutes} min ago"
    if minutes < 1440:
        return f"{minutes // 60} hr ago"
    days = minutes // 1440
    return f"{days} day{'' if days == 1 else 's'} ago"


def dashboard(engine, user, active) -> dict:
    with engine.connect() as conn:
        zone, today = common.calendar(conn, user.tenant_id)
        where, params = [], {"clinic_today": today}
        _scope(conn, user, active, where, params)
        scoped = " AND ".join(where)

        now = datetime.now(UTC)
        month = datetime(now.year, now.month, 1, tzinfo=UTC)
        following = datetime(now.year + now.month // 12, now.month % 12 + 1, 1, tzinfo=UTC)
        previous = datetime(now.year - (now.month == 1), (now.month - 2) % 12 + 1, 1, tzinfo=UTC)
        first = datetime(now.year, now.month, now.day, tzinfo=UTC) - timedelta(days=6)
        params |= {"month": month, "following": following, "previous": previous,
                   "first": first, "end": first + timedelta(days=7)}

        rows = repo.dashboard_rows(conn, scoped, params)
        totals, months, modes = rows["totals"], rows["months"], rows["modes"]
        departments, recent = rows["departments"], rows["recent"]
        revenue = {r["day"]: amount(r["amount"]) for r in rows["revenue"]}
        collections = {r["day"]: amount(r["amount"]) for r in rows["collections"]}

    total, collected = fixed(totals["revenue"]), fixed(totals["collected"])
    before, current = amount(months["before"]), amount(months["current"])
    if before > 0:
        change = fixed((current - before) / before * 100, 1)
    else:
        change = 100 if current > 0 else 0
    trend = []
    for offset in range(7):
        date = first + timedelta(days=offset)
        key = f"{date:%Y-%m-%d}"
        trend.append({"date": f"{date.day} {date:%b}", "revenue": fixed(revenue.get(key, 0)),
                      "collections": fixed(collections.get(key, 0))})
    mode_total = sum(amount(m["amount"]) for m in modes)

    def payment(row):
        invoice = {**row, "dueDate": row["dueDate"] and str(row["dueDate"])[:10]}
        status = common.display_status(invoice, today)
        value = row["total"]
        if status in ("Pending", "Overdue") and amount(row["amountDue"]):
            value = row["amountDue"]
        return {"id": str(row["id"]),
                "patient": "Patient" if row["patient"] is None else row["patient"],
                "amount": fixed(value),
                "method": (row["paymentMethod"] or "").strip()
                or ("Pending" if status == "Pending" else "Unpaid"),
                "time": _ago(row["activity"]), "status": status}

    return {
        "kpis": {
            "totalRevenue": total, "revenueChangePercent": change,
            "collectedAmount": collected,
            "collectionRatePercent": fixed(collected / total * 100, 1) if total > 0 else 0,
            "outstandingAmount": fixed(totals["outstanding"]),
            "pendingInvoicesCount": int(totals["pending"]) + int(totals["overdue"]),
            "overdueAmount": fixed(totals["late"]),
            "overdueInvoicesCount": int(totals["overdue"]),
        },
        "secondaryStats": {
            "paidCount": int(totals["paid"]), "pendingCount": int(totals["pending"]),
            "partialCount": int(totals["partial"]), "totalInvoices": int(totals["invoices"]),
        },
        "revenueCollections7Days": trend,
        "paymentModeBreakdown": [{
            "name": m["name"] or "Other", "amount": fixed(m["amount"]),
            "percentage": math.floor(fixed(m["amount"]) / mode_total * 100 + 0.5)
            if mode_total > 0 else 0} for m in modes],
        "revenueByDepartment": [{"dept": d["dept"] or "General", "revenue": fixed(d["revenue"])}
                                for d in departments],
        "recentPayments": [payment(r) for r in recent],
    }
