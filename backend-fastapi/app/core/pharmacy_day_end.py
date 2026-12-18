"""buildDayEndSettlement: the money of one day, by tender."""

from datetime import UTC, datetime

from sqlalchemy.engine import Connection

from app.core.pharmacy_common import fetch_all, scalar
from app.core.pharmacy_values import round2

TENDERS = ("Cash", "Card", "UPI", "Online")


def today() -> str:
    return datetime.now(UTC).date().isoformat()


def credit_note_refunds(conn: Connection, tenant: str, date: str, branch_id=None,
                        pharmacy_id=None) -> list[dict]:
    """A note raised before refunds were recorded one by one is read off itself."""
    params = {"t": tenant, "d": date}
    scoped = ""
    if branch_id:
        scoped += ' AND note."branchId" = :branch'
        params["branch"] = branch_id
    if pharmacy_id:
        scoped += ' AND s."pharmacyId" = :pharmacy'
        params["pharmacy"] = pharmacy_id
    return fetch_all(
        conn,
        'SELECT r.method::text AS method, r.amount FROM pharmacy_credit_note_refunds r'
        ' JOIN pharmacy_credit_notes note ON note.id = r."creditNoteId"'
        ' LEFT JOIN pharmacy_pos_sales s ON s.id = note."saleId"'
        ' WHERE r."tenantId" = :t AND r."refundedOn" = :d'
        f' AND r."deletedAt" IS NULL AND note."deletedAt" IS NULL{scoped}'
        ' UNION ALL SELECT note."refundMethod"::text, note."refundedAmount"'
        ' FROM pharmacy_credit_notes note'
        ' LEFT JOIN pharmacy_pos_sales s ON s.id = note."saleId"'
        ' WHERE note."tenantId" = :t AND note."noteDate" = :d AND note."deletedAt" IS NULL'
        ' AND note."refundedAmount" > 0 AND note."refundMethod" IS NOT NULL'
        ' AND NOT EXISTS (SELECT 1 FROM pharmacy_credit_note_refunds r'
        f' WHERE r."creditNoteId" = note.id AND r."deletedAt" IS NULL){scoped}', **params)


def settlement(conn: Connection, tenant: str, date: str, branch_id=None, pharmacy_id=None) -> dict:
    params = {"t": tenant, "d": date}
    own, joined = "", ""
    if branch_id:
        own += ' AND "branchId" = :branch'
        joined += ' AND s."branchId" = :branch'
        params["branch"] = branch_id
    if pharmacy_id:
        own += ' AND "pharmacyId" = :pharmacy'
        joined += ' AND s."pharmacyId" = :pharmacy'
        params["pharmacy"] = pharmacy_id
    sales = fetch_all(conn, 'SELECT id, kind::text AS kind, "walletAmount", "totalAmount",'
                            ' "dueAmount" FROM pharmacy_pos_sales WHERE "tenantId" = :t'
                            f' AND "invoiceDate" = :d AND "deletedAt" IS NULL{own} LIMIT 20000',
                      **params)
    tenders = fetch_all(
        conn, 'SELECT p.method::text AS method, p.amount, p."entryType"::text AS "entryType",'
              ' s.kind::text AS kind FROM pharmacy_pos_sale_payments p'
              ' INNER JOIN pharmacy_pos_sales s ON s.id = p."saleId"'
              ' WHERE p."tenantId" = :t AND s."tenantId" = :t AND s."deletedAt" IS NULL'
              ' AND p."deletedAt" IS NULL AND COALESCE(p."collectedOn", s."invoiceDate") = :d'
              f'{joined} LIMIT 40000', **params)
    by_method: dict = {}
    for tender in tenders:
        amount = round2(tender["amount"])
        entry = by_method.setdefault(tender["method"], {"collected": 0, "refunded": 0})
        if tender["kind"] == "Adjustment":
            entry["refunded"] = round2(entry["refunded"] + amount)
        elif tender["entryType"] == "Refund":
            entry["refunded"] = round2(entry["refunded"] + abs(amount))
        else:
            entry["collected"] = round2(entry["collected"] + amount)
    for refund in credit_note_refunds(conn, tenant, date, branch_id, pharmacy_id):
        named = str(refund["method"] or "").strip().lower()
        method = next((m for m in TENDERS if m.lower() == named), None)
        amount = round2(refund["amount"])
        if not method or amount <= 0:
            continue
        entry = by_method.setdefault(method, {"collected": 0, "refunded": 0})
        entry["refunded"] = round2(entry["refunded"] + amount)

    only = [s for s in sales if s["kind"] == "Sale"]
    ids = [str(s["id"]) for s in only]
    since = 0
    if ids:
        later = scalar(
            conn, 'SELECT COALESCE(SUM(p.amount), 0) FROM pharmacy_pos_sale_payments p'
                  ' INNER JOIN pharmacy_pos_sales s ON s.id = p."saleId" WHERE p."tenantId" = :t'
                  ' AND p."saleId" = ANY(CAST(:ids AS uuid[])) AND p."deletedAt" IS NULL'
                  ' AND COALESCE(p."collectedOn", s."invoiceDate") > :d',
            t=tenant, ids=ids, d=date)
        credit = scalar(
            conn, 'SELECT COALESCE(SUM("adjustedAgainstDueAmount"), 0) FROM pharmacy_credit_notes'
                  ' WHERE "tenantId" = :t AND "saleId" = ANY(CAST(:ids AS uuid[]))'
                  ' AND "noteDate" > :d AND "deletedAt" IS NULL', t=tenant, ids=ids, d=date)
        since = round2(float(later or 0) + float(credit or 0))
    methods = []
    for method in TENDERS:
        entry = by_method.get(method, {"collected": 0, "refunded": 0})
        methods.append({"method": method, **entry,
                        "net": round2(entry["collected"] - entry["refunded"])})
    cash = methods[0]["net"]
    banked = round2(sum(m["net"] for m in methods[1:]))
    return {
        "date": date, "billCount": len(only), "adjustmentCount": len(sales) - len(only),
        "billedAmount": round2(sum(float(s["totalAmount"] or 0) for s in only)),
        "methods": methods,
        "walletSettled": round2(sum(float(s["walletAmount"] or 0) for s in sales)),
        "dueAmount": round2(round2(sum(float(s["dueAmount"] or 0) for s in only)) + since),
        "expectedCash": cash, "expectedBanked": banked, "expectedTotal": round2(cash + banked),
    }
