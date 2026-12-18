"""pharmacy.sales-payments.ts: one sign rule for the register's rows and its totals."""

from datetime import timedelta

from app.core.pharmacy_values import day, round2

from app.modules.pharmacy_reconciliation.entity.pharmacy_reconciliation_entity import (  # noqa: F401
    ENTRY_TYPES,
    RETURN_REFUND,
    UNKNOWN_OPERATOR,
)


def _number(value) -> float:
    return float(value) if value is not None else 0.0


def classify_tender(amount, entry_type, sale_kind) -> dict:
    """Which way one tender moved money, by the day-end rules."""
    amount = round2(_number(amount))
    if sale_kind == "Adjustment":
        return {"collected": 0, "refunded": amount, "net": round2(-amount)}
    if entry_type in ("Refund", RETURN_REFUND):
        size = abs(amount)
        return {"collected": 0, "refunded": size, "net": round2(-size)}
    return {"collected": amount, "refunded": 0, "net": amount}


def iso_date_only(value) -> str | None:
    return str(value)[:10] if value else None


def shift_iso_date(iso: str, days: int) -> str:
    """`YYYY-MM-DD` plus or minus whole days; anything else fails as NestJS does (a 500)."""
    return (day(iso) + timedelta(days=days)).isoformat()


def register_row(raw: dict, names: dict) -> dict:
    sign = classify_tender(raw["amount"], raw["entryType"], raw["saleKind"])
    collected_on, invoice_date = iso_date_only(raw["collectedOn"]), iso_date_only(raw["invoiceDate"])
    operator = raw["paymentCreatedBy"] or raw["saleCreatedBy"] or None
    return {
        "id": raw["id"], "saleId": raw["saleId"],
        "invoiceNumber": raw["invoiceNumber"] if raw["invoiceNumber"] is not None
        else raw["saleCode"], "invoiceDate": invoice_date, "collectedOn": collected_on,
        "paymentDate": collected_on or invoice_date, "method": raw["method"],
        "amount": sign["net"], "collected": sign["collected"], "refunded": sign["refunded"],
        "entryType": raw["entryType"] if raw["entryType"] is not None else "Sale",
        "referenceNo": raw["referenceNo"],
        "saleKind": raw["saleKind"] if raw["saleKind"] is not None else "Sale",
        "branchId": raw["branchId"], "branchName": raw["branchName"],
        "pharmacyId": raw["pharmacyId"], "pharmacyName": raw["pharmacyName"],
        "operatorId": operator,
        "operatorName": (operator and names.get(str(operator))) or UNKNOWN_OPERATOR,
        "customerName": raw["customerName"]}


def _empty() -> dict:
    return {"count": 0, "refundCount": 0, "collected": 0, "refunded": 0, "net": 0}


def _add(totals: dict, row: dict) -> None:
    totals["count"] += 1
    if row["refunded"] > 0 and row["collected"] == 0:
        totals["refundCount"] += 1
    totals["collected"] = round2(totals["collected"] + row["collected"])
    totals["refunded"] = round2(totals["refunded"] + row["refunded"])
    totals["net"] = round2(totals["collected"] - totals["refunded"])


def summarise(rows: list, methods: tuple = ()) -> dict:
    """The register's totals, from the register's own rows."""
    by_method = {m: _empty() for m in methods}
    by_entry: dict = {}
    by_operator: dict = {}
    totals = _empty()
    for row in rows:
        _add(by_method.setdefault(row["method"], _empty()), row)
        _add(by_entry.setdefault(row["entryType"], _empty()), row)
        key = row["operatorId"] or ""
        operator = by_operator.setdefault(key, {"operatorId": row["operatorId"],
                                                "operatorName": row["operatorName"],
                                                "totals": _empty()})
        _add(operator["totals"], row)
        _add(totals, row)
    return {
        "byMethod": [{"method": m, **t} for m, t in by_method.items()],
        "byEntryType": sorted(({"entryType": e, **t} for e, t in by_entry.items()),
                              key=lambda r: r["entryType"]),
        "byOperator": sorted(({"operatorId": o["operatorId"], "operatorName": o["operatorName"],
                               **o["totals"]} for o in by_operator.values()),
                             key=lambda r: r["net"], reverse=True),
        "totals": totals}
