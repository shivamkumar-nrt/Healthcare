"""The pure accounting rules. Port of pharmacy.accounting.ts."""

from datetime import date

from app.common.filters.errors import bad_request
from app.core.pharmacy_values import day, locale_key, round2
from app.modules.pharmacy_accounting.entity.pharmacy_accounting_entity import GROUPS

GROUP = {g[0]: {"nature": g[1], "statement": g[2], "sortOrder": g[4]} for g in GROUPS}
BUCKETS = ("notDue", "days1To30", "days31To60", "days61To90", "over90")
MONEY_BOOKS = ("Cash-in-Hand", "Bank Accounts")

# voucher type: groups a debit must hit, groups a credit must hit, what it means
TYPE_RULES = {
    "Receipt": (MONEY_BOOKS, None, "Money coming in must land in cash or a bank account."),
    "Payment": (None, MONEY_BOOKS, "Money going out must leave cash or a bank account."),
    "Contra": (MONEY_BOOKS, MONEY_BOOKS, "A contra moves money between the clinic\u2019s own cash"
               " and bank accounts, and touches nothing else."),
    "Journal": (None, None, "Adjustments that belong in no other book."),
    "Sales": (None, ("Sales Accounts",), "A sale credits a sales account."),
    "Purchase": (("Purchase Accounts",), None, "A purchase debits a purchase account."),
    "Debit Note": (("Sundry Creditors",), None,
                   "A debit note reduces what is owed to a supplier."),
    "Credit Note": (None, ("Sundry Debtors",), "A credit note reduces what a customer owes."),
}


def financial_year_of(value: str | date) -> str:
    value = day(value) if isinstance(value, str) else value
    start = value.year if value.month >= 4 else value.year - 1
    return f"{start}-{(start + 1) % 100:02d}"


def financial_year_range(year: str) -> tuple[str, str]:
    if len(year) != 7 or year[4] != "-" or not (year[:4] + year[5:]).isdigit():
        raise ValueError("Invalid financial year")  # a plain Error in NestJS: a 500
    start = int(year[:4])
    return f"{start}-04-01", f"{start + 1}-03-31"


def days_between(start: str, end: str) -> int:
    try:
        return (day(end) - day(start)).days
    except ValueError:
        return 0


def normalise_lines(lines: list) -> tuple[list[dict], float, float]:
    out = []
    for index, line in enumerate(lines):
        debit, credit = round2(line.get("debit")), round2(line.get("credit"))
        if debit < 0 or credit < 0:
            raise bad_request("A voucher line cannot carry a negative amount. Put it on the other"
                              " side instead.")
        if debit > 0 and credit > 0:
            raise bad_request("A voucher line is either a debit or a credit, never both. Split it"
                              " into two lines.")
        if debit == 0 and credit == 0:
            raise bad_request("A voucher line must carry an amount.")
        out.append({"ledgerAccountId": line["ledgerAccountId"], "lineNo": index + 1,
                    "debit": debit, "credit": credit, "narration": line.get("narration")})
    total_debit = round2(sum(x["debit"] for x in out))
    total_credit = round2(sum(x["credit"] for x in out))
    if total_debit != total_credit:
        raise bad_request(f"Voucher does not balance: debits {total_debit:.2f} vs credits"
                          f" {total_credit:.2f}")
    if total_debit == 0:
        raise bad_request("A voucher must move a non-zero amount.")
    return out, total_debit, total_credit


def type_shape_fault(voucher_type: str, lines: list[dict]) -> str | None:
    debit_in, credit_in, description = TYPE_RULES[voucher_type]
    for side, groups, verb in (("debit", debit_in, "debits"), ("credit", credit_in, "credits")):
        if groups and not any(x[side] > 0 and x["group"] in groups for x in lines):
            return f"{voucher_type}: {description} No line {verb} {' or '.join(groups)}."
    return None


def balances(accounts: list[dict], movements: list[dict]) -> list[dict]:
    moved: dict[str, list[float]] = {}
    for m in movements:
        sums = moved.setdefault(m["ledgerAccountId"], [0.0, 0.0])
        sums[0] += m["debit"]
        sums[1] += m["credit"]
    out = []
    for a in accounts:
        magnitude = abs(round2(a["openingBalance"]))
        opening = -magnitude if a["openingBalanceType"] == "Cr" else magnitude
        debit, credit = (round2(x) for x in moved.get(a["id"], (0, 0)))
        closing = round2(opening + debit - credit)
        out.append({
            "ledgerAccountId": a["id"], "name": a["name"], "code": a["code"], "group": a["group"],
            "nature": GROUP.get(a["group"], {}).get("nature", "Asset"),
            "openingDebit": opening if opening > 0 else 0,
            "openingCredit": -opening if opening < 0 else 0,
            "periodDebit": debit, "periodCredit": credit, "closingNetDebit": closing,
            "closingDebit": closing if closing > 0 else 0,
            "closingCredit": -closing if closing < 0 else 0,
        })
    return out


def _order(group) -> int:
    return GROUP.get(group, {}).get("sortOrder", 999)


def total(rows, pick) -> float:
    return round2(sum(pick(r) for r in rows))


def trial_balance(as_on: str, rows: list[dict], include_zero=None) -> dict:
    rows = sorted(
        (r for r in rows if include_zero is not False or r["closingDebit"] or r["closingCredit"]
         or r["periodDebit"] or r["periodCredit"]),
        key=lambda r: (_order(r["group"]), locale_key(r["name"])))
    debit = total(rows, lambda r: r["closingDebit"])
    credit = total(rows, lambda r: r["closingCredit"])
    difference = round2(debit - credit)
    return {
        "asOn": as_on, "rows": rows,
        **{f"total{k[0].upper()}{k[1:]}": total(rows, lambda r: r[k])
           for k in ("openingDebit", "openingCredit", "periodDebit", "periodCredit")},
        "totalClosingDebit": debit, "totalClosingCredit": credit,
        "difference": difference, "isBalanced": difference == 0,
    }


def group_summary(rows: list[dict]) -> list[dict]:
    found = {g[0]: {"group": g[0], "nature": g[1], "closingDebit": 0, "closingCredit": 0,
                    "ledgerCount": 0} for g in GROUPS}
    for b in rows:
        row = found.get(b["group"])
        if row:
            row["closingDebit"] = round2(row["closingDebit"] + b["closingDebit"])
            row["closingCredit"] = round2(row["closingCredit"] + b["closingCredit"])
            row["ledgerCount"] += 1
    return sorted((r for r in found.values() if r["ledgerCount"]), key=lambda r: _order(r["group"]))


def _line(row, amount) -> dict:
    return {"label": row["name"], "group": row["group"], "amount": round2(amount),
            "ledgerAccountId": row["ledgerAccountId"]}


def _amount(line):
    return line["amount"]


def trading_account(rows: list[dict], opening: float, closing: float) -> dict:
    def of(*groups):
        return [r for r in rows if r["group"] in groups]

    debit_side = [{"label": "Opening Stock", "group": "Stock-in-Hand", "amount": round2(opening)}]
    debit_side += [_line(r, r["closingNetDebit"])
                   for r in of("Purchase Accounts", "Direct Expenses")]
    credit_side = [_line(r, -r["closingNetDebit"]) for r in of("Sales Accounts", "Direct Incomes")]
    credit_side.append({"label": "Closing Stock", "group": "Stock-in-Hand",
                        "amount": round2(closing)})
    debit, credit = total(debit_side, _amount), total(credit_side, _amount)
    result = round2(credit - debit)
    sales = total(of("Sales Accounts"), lambda r: -r["closingNetDebit"])
    purchases = total(of("Purchase Accounts"), lambda r: r["closingNetDebit"])
    return {
        "debitSide": debit_side, "creditSide": credit_side,
        "totalDebit": debit, "totalCredit": credit,
        "grossProfit": result if result > 0 else 0, "grossLoss": -result if result < 0 else 0,
        "netSales": sales, "costOfGoodsSold": round2(opening + purchases - closing),
        "hasNoPostedTrade": sales == 0 and purchases == 0
        and (round2(opening) != 0 or round2(closing) != 0),
    }


def profit_and_loss(rows: list[dict], trading: dict) -> dict:
    debit_side, credit_side = [], []
    if trading["grossProfit"] > 0:
        credit_side.append({"label": "Gross Profit b/d", "group": None,
                            "amount": round2(trading["grossProfit"])})
    if trading["grossLoss"] > 0:
        debit_side.append({"label": "Gross Loss b/d", "group": None,
                           "amount": round2(trading["grossLoss"])})
    debit_side += [_line(r, r["closingNetDebit"])
                   for r in rows if r["group"] == "Indirect Expenses"]
    credit_side += [_line(r, -r["closingNetDebit"])
                    for r in rows if r["group"] == "Indirect Incomes"]
    debit, credit = total(debit_side, _amount), total(credit_side, _amount)
    result = round2(credit - debit)
    return {
        "debitSide": debit_side, "creditSide": credit_side,
        "totalDebit": debit, "totalCredit": credit,
        "netProfit": result if result > 0 else 0, "netLoss": -result if result < 0 else 0,
        "indirectIncome": total([x for x in credit_side if x["group"] == "Indirect Incomes"],
                                _amount),
        "indirectExpense": total([x for x in debit_side if x["group"] == "Indirect Expenses"],
                                 _amount),
    }


def balance_sheet(as_on: str, rows: list[dict], profit: dict, closing_stock: float) -> dict:
    liabilities, assets = [], []
    for row in rows:
        definition = GROUP.get(row["group"])
        if not definition or definition["statement"] != "BalanceSheet" \
                or row["group"] == "Stock-in-Hand":
            continue
        if definition["nature"] == "Asset":
            assets.append(_line(row, row["closingNetDebit"]))
        else:
            liabilities.append(_line(row, -row["closingNetDebit"]))
    assets.append({"label": "Closing Stock", "group": "Stock-in-Hand",
                   "amount": round2(closing_stock)})
    for key, label, sign in (("netProfit", "Profit for the period", 1),
                             ("netLoss", "Loss for the period", -1)):
        if profit[key] > 0:
            liabilities.append({"label": label, "group": "Capital Account",
                                "amount": round2(sign * profit[key])})
    for side in (liabilities, assets):
        side.sort(key=lambda x: (_order(x["group"]), locale_key(x["label"])))
    owed, owned = total(liabilities, _amount), total(assets, _amount)
    difference = round2(owned - owed)
    return {"asOn": as_on, "liabilities": liabilities, "assets": assets, "totalLiabilities": owed,
            "totalAssets": owned, "difference": difference, "isBalanced": difference == 0}


def financial_ratios(x: dict) -> list[dict]:
    def divide(a, b):
        return None if b == 0 else round2(a / b)

    def percent(a, b):
        return None if b == 0 else round2(a / b * 100)

    days = x["periodDays"]
    turnover = divide(x["costOfGoodsSold"], x["averageStock"])
    rows = (
        ("currentRatio", "Current Ratio", divide(x["currentAssets"], x["currentLiabilities"]),
         "ratio", "Current assets \u00f7 current liabilities"),
        ("quickRatio", "Quick Ratio",
         divide(round2(x["currentAssets"] - x["stockInHand"]), x["currentLiabilities"]),
         "ratio", "(Current assets \u2212 stock) \u00f7 current liabilities"),
        ("grossMargin", "Gross Profit Margin", percent(x["grossProfit"], x["netSales"]),
         "percent", "Gross profit \u00f7 net sales"),
        ("netMargin", "Net Profit Margin", percent(x["netProfit"], x["netSales"]),
         "percent", "Net profit \u00f7 net sales"),
        ("inventoryTurnover", "Inventory Turnover", turnover,
         "times", "Cost of goods sold \u00f7 average stock"),
        ("inventoryDays", "Days Inventory Held",
         None if not turnover else round2(days / turnover),
         "days", "Period days \u00f7 inventory turnover"),
        ("debtorDays", "Debtor Days",
         None if x["netSales"] == 0 else round2(x["averageDebtors"] / x["netSales"] * days),
         "days", "Average debtors \u00f7 net sales \u00d7 period days"),
        ("creditorDays", "Creditor Days",
         None if x["netPurchases"] == 0
         else round2(x["averageCreditors"] / x["netPurchases"] * days),
         "days", "Average creditors \u00f7 net purchases \u00d7 period days"),
    )
    return [dict(zip(("key", "label", "value", "unit", "basis"), r)) for r in rows]


def outstanding_report(as_on: str, documents: list[dict]) -> dict:
    totals = dict.fromkeys(BUCKETS, 0)
    rows = []
    for d in documents:
        balance = max(0, round2(d["amount"] - d["settled"]))
        if balance == 0:
            continue
        overdue = max(0, days_between(d["dueDate"] or d["documentDate"], as_on))
        aged = days_between(d["dueDate"], as_on) if d["dueDate"] else overdue
        bucket = BUCKETS[0 if aged <= 0 else 1 if aged <= 30 else 2 if aged <= 60
                         else 3 if aged <= 90 else 4]
        totals[bucket] = round2(totals[bucket] + balance)
        rows.append(d | {"balance": balance, "daysOverdue": overdue, "bucket": bucket})
    rows.sort(key=lambda r: -r["daysOverdue"])
    return {"asOn": as_on, "rows": rows, "totals": totals,
            "totalOutstanding": round2(sum(totals.values()))}


def suggest_matches(statement: list[dict], vouchers: list[dict], tolerance: int = 5) -> list[dict]:
    used_voucher, used_statement, out = set(), set(), []

    def bank(line):
        return round2(line["withdrawal"] - line["deposit"])

    def book(line):
        return round2(line["credit"] - line["debit"])

    def reference(value):
        return "".join(c for c in value or "" if c in "0123456789").lstrip("0")

    def take(line, match, confidence, reason):
        used_voucher.add(match["voucherLineId"])
        used_statement.add(line["id"])
        out.append({"statementLineId": line["id"], "voucherLineId": match["voucherLineId"],
                    "confidence": confidence, "reason": reason})

    for line in statement:
        wanted = reference(line["referenceNo"])
        if not wanted:
            continue
        match = next((v for v in vouchers if v["voucherLineId"] not in used_voucher
                      and reference(v["instrumentNo"]) == wanted and book(v) == bank(line)), None)
        if match:
            take(line, match, "exact", f"Instrument {line['referenceNo']} for the same amount")
    for line in statement:
        if line["id"] in used_statement:
            continue
        near = [v for v in vouchers if v["voucherLineId"] not in used_voucher
                and book(v) == bank(line)
                and abs(days_between(v["voucherDate"], line["statementDate"])) <= tolerance]
        if len(near) == 1:
            take(line, near[0], "likely",
                 f"Only entry for \u20b9{abs(bank(line)):.2f} within {tolerance} days")
    return out
