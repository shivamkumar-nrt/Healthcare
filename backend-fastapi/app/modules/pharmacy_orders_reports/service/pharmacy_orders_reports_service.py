"""Day-end position, customer credit ledger and ops KPIs."""

from datetime import UTC, date, timedelta

from app.core.pharmacy_orders import today
from app.core.pharmacy_values import round2
from app.modules.pharmacy_orders_reports.repository import pharmacy_orders_reports_repository as repo
from app.modules.pharmacy_orders_reports.entity.pharmacy_orders_reports_entity import METHODS, REMINDER_WINDOW_DAYS


def add_days(day: str, days: int) -> str:
    return (date.fromisoformat(str(day)[:10]) + timedelta(days=days)).isoformat()


def days_between(start: str, end: str) -> int:
    """daysBetweenDates: whole days from `start` to `end`."""
    return (date.fromisoformat(str(end)[:10]) - date.fromisoformat(str(start)[:10])).days


def day_end(conn, tenant: str, query: dict) -> dict:
    day = (query.get("date") or "").strip() or today()
    sales = repo.day_sales(conn, tenant, day, query)
    tenders = repo.day_tenders(conn, tenant, day, query)
    by_method: dict = {}
    for tender in tenders:
        amount = round2(tender["amount"] or 0)
        entry = by_method.setdefault(tender["method"], {"collected": 0, "refunded": 0})
        # A refund on an edited bill is stored negative; an adjustment's tenders go the other way.
        if tender["kind"] == "Adjustment":
            entry["refunded"] = round2(entry["refunded"] + amount)
        elif tender["entryType"] == "Refund":
            entry["refunded"] = round2(entry["refunded"] + abs(amount))
        else:
            entry["collected"] = round2(entry["collected"] + amount)
    for refund in repo.credit_note_refunds(conn, tenant, day, query):
        wanted = str(refund["method"] or "").strip().lower()
        method = next((m for m in METHODS if m.lower() == wanted), None)
        amount = round2(refund["amount"] or 0)
        if not method or amount <= 0:
            continue
        entry = by_method.setdefault(method, {"collected": 0, "refunded": 0})
        entry["refunded"] = round2(entry["refunded"] + amount)
    only = [s for s in sales if s["kind"] == "Sale"]
    wallet = round2(sum(float(s["walletAmount"] or 0) for s in sales))
    billed = round2(sum(float(s["totalAmount"] or 0) for s in only))
    settled_since = 0
    if only:
        ids = [str(s["id"]) for s in only]
        later = repo.later_payments(conn, tenant, ids, day)
        credit = repo.later_credit_adjustments(conn, tenant, ids, day)
        settled_since = round2(float(later["amount"]) + float(credit["amount"]))
    due_now = round2(sum(float(s["dueAmount"] or 0) for s in only))
    methods = []
    for method in METHODS:
        entry = by_method.get(method, {"collected": 0, "refunded": 0})
        methods.append({"method": method, "collected": entry["collected"],
                        "refunded": entry["refunded"],
                        "net": round2(entry["collected"] - entry["refunded"])})
    cash = next((m["net"] for m in methods if m["method"] == "Cash"), 0)
    banked = round2(sum(m["net"] for m in methods if m["method"] != "Cash"))
    return {"date": day, "billCount": len(only), "adjustmentCount": len(sales) - len(only),
            "billedAmount": billed, "methods": methods, "walletSettled": wallet,
            "dueAmount": round2(due_now + settled_since), "expectedCash": cash,
            "expectedBanked": banked, "expectedTotal": round2(cash + banked)}


def patient_credit(conn, tenant: str, query: dict) -> dict:
    as_of = (query.get("asOf") or "").strip() or today()
    sales = repo.unpaid_sales(conn, tenant, query)
    customers: dict = {}
    for sale in sales:
        outstanding = round2(sale["dueAmount"] or 0)
        if outstanding <= 0:
            continue
        key = (f"patient:{sale['patientId']}" if sale["patientId"] else
               f"mobile:{sale['customerMobile']}" if sale["customerMobile"] else
               f"sale:{sale['id']}")
        invoice = sale["invoiceDate"][:10] if sale["invoiceDate"] else as_of
        age = max(0, days_between(invoice, as_of))
        row = customers.get(key)
        if row is None:
            row = customers[key] = {
                "key": key, "patientId": str(sale["patientId"]) if sale["patientId"] else None,
                "customerName": sale["customerName"] if sale["customerName"] is not None
                else "Walk-in", "customerMobile": sale["customerMobile"], "billCount": 0,
                "outstanding": 0, "oldestInvoiceDate": invoice, "oldestDays": age,
                "buckets": {"current": 0, "days30": 0, "days60": 0, "days90Plus": 0},
                "bills": []}
        row["billCount"] += 1
        row["outstanding"] = round2(row["outstanding"] + outstanding)
        if invoice < row["oldestInvoiceDate"]:
            row["oldestInvoiceDate"], row["oldestDays"] = invoice, age
        bucket = ("current" if age <= 30 else "days30" if age <= 60 else
                  "days60" if age <= 90 else "days90Plus")
        row["buckets"][bucket] = round2(row["buckets"][bucket] + outstanding)
        row["bills"].append({
            "saleId": str(sale["id"]), "invoiceNumber": sale["invoiceNumber"] or sale["code"],
            "invoiceDate": invoice, "totalAmount": round2(sale["totalAmount"] or 0),
            "paidAmount": round2(sale["paidAmount"] or 0), "outstanding": outstanding,
            "ageDays": age})
    minimum = max(0, float(query.get("minOutstanding") or 0))
    rows = sorted((r for r in customers.values() if r["outstanding"] >= minimum),
                  key=lambda r: -r["oldestDays"])
    totals = {"customers": 0, "bills": 0, "outstanding": 0, "current": 0, "days30": 0,
              "days60": 0, "days90Plus": 0}
    for row in rows:
        totals["customers"] += 1
        totals["bills"] += row["billCount"]
        totals["outstanding"] = round2(totals["outstanding"] + row["outstanding"])
        for bucket, value in row["buckets"].items():
            totals[bucket] = round2(totals[bucket] + value)
    return {"asOf": as_of, "rows": rows, "totals": totals}


def _percent(part, whole) -> float:
    return round2(part / whole * 100) if whole > 0 else 0


def _reminder_outcome(reminders: list, visits: list, window: int) -> dict:
    first: dict = {}
    for patient, sent in reminders:
        if patient not in first or sent < first[patient]:
            first[patient] = sent
    seen: dict = {}
    for patient, sold in visits:
        seen.setdefault(patient, []).append(sold)
    returned = 0
    for patient, sent in first.items():
        deadline = add_days(sent, max(1, window))
        if any(sent <= sold <= deadline for sold in seen.get(patient, [])):
            returned += 1
    return {"windowDays": window, "remindersSent": len(reminders), "patientsReminded": len(first),
            "patientsReturned": returned, "returnRatePercent": _percent(returned, len(first))}


def ops_kpis(conn, tenant: str, query: dict) -> dict:
    end = (query.get("dateTo") or "").strip() or today()
    start = (query.get("dateFrom") or "").strip() or add_days(end, -30)
    sales = repo.period_sales(conn, tenant, start, end, query)
    count = len(sales)
    net = round2(sum(float(s["totalAmount"] or 0) for s in sales))
    items = sum(float(s["itemCount"] or 0) for s in sales)
    days = max(1, days_between(start, end) + 1)
    linked = sum(1 for s in sales if s["prescriptionId"])
    sent = repo.refill_reminders(conn, tenant, start, end)
    reminders = [(str(r["patientId"]),
                  r["occurredAt"].astimezone(UTC).date().isoformat()) for r in sent]
    visits = [(str(s["patientId"]), s["invoiceDate"][:10]) for s in sales
              if s["patientId"] and s["invoiceDate"]]
    stock_outs = repo.stock_out_count(conn, tenant)
    settings = repo.near_expiry_settings(conn, tenant)
    horizon = add_days(end, int(settings["days"]) if settings and settings["days"] is not None
                       else 90)
    at_risk = repo.value_at_risk(conn, tenant, end, horizon)
    return {
        "period": {"from": start, "to": end, "days": days},
        "bills": {"count": count, "perDay": round2(count / days),
                  "averageValue": round2(net / count) if count else 0,
                  "averageItems": round2(items / count) if count else 0},
        "netSales": net,
        "prescriptionLinkedPercent": round2(linked / count * 100) if count > 0 else 0,
        "reminderOutcome": _reminder_outcome(reminders, visits, REMINDER_WINDOW_DAYS),
        "stockOuts": stock_outs, "nearExpiryValueAtRisk": round2(at_risk)}


