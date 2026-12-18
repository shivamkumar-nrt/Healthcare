"""pharmacy.tally.ts: vouchers, the XML envelope and the CSV. Negative amounts are debits."""

import math
import re

DEFAULT_MAP = {
    "salesByRate": {r: f"Sales – Pharmacy @{r}%" for r in ("0", "5", "12", "18", "28")},
    "purchaseLedger": "Purchase – Pharmacy", "outputCgst": "Output CGST",
    "outputSgst": "Output SGST", "outputIgst": "Output IGST", "inputCgst": "Input CGST",
    "inputSgst": "Input SGST", "inputIgst": "Input IGST", "outputCess": "Output Cess",
    "inputCess": "Input Cess", "roundOff": "Round Off", "discountLedger": "Discount Allowed",
    "deliveryIncomeLedger": "Delivery Charges", "cashLedger": "Cash-in-hand",
    "cardLedger": "Bank – Card Settlement", "upiLedger": "Bank – UPI",
    "gatewayLedger": "Payment Gateway", "patientAdvanceLedger": "Advance from Patients",
    "writeOffLedger": "Stock Written Off", "sundryCreditorsGroup": "Sundry Creditors",
    "sundryDebtorsGroup": "Sundry Debtors", "defaultSalesLedger": "Sales – Pharmacy"}


def js_text(value) -> str:
    """String(number)."""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def _fixed(value: float) -> str:
    return f"{value + 0.0:.2f}"


def _cents(value: float) -> float:
    return math.floor(value * 100 + 0.5) / 100


def _entry(ledger: str, amount: float, debit: bool | None = None) -> dict:
    return {"ledger": ledger, "amount": amount, "debit": amount < 0 if debit is None else debit}


def _sales_ledger(rate, ledgers: dict) -> str:
    found = ledgers["salesByRate"].get(js_text(rate))
    return ledgers["defaultSalesLedger"] if found is None else found


def _payment_ledger(method: str, ledgers: dict) -> str:
    key = {"cash": "cashLedger", "card": "cardLedger", "upi": "upiLedger"}
    return ledgers[key.get(method.strip().lower(), "gatewayLedger")]


def _voucher(kind: str, day: str, number: str, narration: str, entries: list,
             party: str | None = None) -> dict:
    return {"type": kind, "date": day[:10].replace("-", ""), "number": number,
            "narration": narration, "party": party, "entries": entries}


def sales_voucher(sale: dict, ledgers: dict) -> dict:
    registered = bool(sale["buyerGstin"])
    entries = [_entry(sale["customerName"] if registered
                      else _payment_ledger(sale["paymentMethod"], ledgers),
                      -abs(sale["totalAmount"]), True)]
    by_ledger: dict = {}
    for line in sale["rateLines"]:
        ledger = _sales_ledger(line["ratePercent"], ledgers)
        by_ledger[ledger] = by_ledger.get(ledger, 0) + line["taxableValue"]
    entries += [_entry(k, abs(v), False) for k, v in by_ledger.items()]
    taxes = (("igstAmount", "outputIgst"),) if sale["isInterState"] else (
        ("cgstAmount", "outputCgst"), ("sgstAmount", "outputSgst"))
    for field, ledger in (*taxes, ("cessAmount", "outputCess")):
        if sale.get(field):
            entries.append(_entry(ledgers[ledger], abs(sale[field]), False))
    delivery = _cents(sale.get("deliveryCharge", 0) - sale.get("deliveryGstAmount", 0))
    if delivery:
        entries.append(_entry(ledgers["deliveryIncomeLedger"], abs(delivery), False))
    if sale["roundOffAmount"]:
        entries.append(_entry(ledgers["roundOff"], sale["roundOffAmount"]))
    number = sale["invoiceNumber"]
    return _voucher("Sales", sale["invoiceDate"], number, f"Pharmacy sale {number}", entries,
                    sale["customerName"] if registered else None)


def credit_note_voucher(note: dict, ledgers: dict) -> dict:
    voucher = sales_voucher(note, ledgers)
    voucher["type"] = "Credit Note"
    voucher["narration"] = f"Pharmacy sales return {note['invoiceNumber']}"
    voucher["entries"] = [_entry(e["ledger"], -e["amount"], not e["debit"])
                          for e in voucher["entries"]]
    return voucher


def purchase_voucher(purchase: dict, ledgers: dict) -> dict:
    entries = [_entry(ledgers["purchaseLedger"], -abs(purchase["taxableValue"]), True)]
    taxes = (("igst", "inputIgst"),) if purchase["igst"] > 0 else (
        ("cgst", "inputCgst"), ("sgst", "inputSgst"))
    for field, ledger in taxes:
        if purchase[field]:
            entries.append(_entry(ledgers[ledger], -abs(purchase[field]), True))
    entries.append(_entry(purchase["supplierName"], abs(purchase["totalAmount"]), False))
    number = purchase["number"]
    return _voucher("Purchase", purchase["date"], number, f"Pharmacy purchase {number}", entries,
                    purchase["supplierName"])


def write_off_journal(code: str, day: str, medicine: str, batch: str, cost: float,
                      ledgers: dict) -> dict:
    return _voucher("Journal", day, code, f"Written off: {medicine} batch {batch}", [
        _entry(ledgers["writeOffLedger"], -abs(cost), True),
        _entry(ledgers["purchaseLedger"], abs(cost), False)])


def day_summaries(sales: list, ledgers: dict, label: str) -> list:
    days: dict = {}
    for sale in sales:
        days.setdefault(sale["invoiceDate"][:10], []).append(sale)
    out = []
    for day, chosen in sorted(days.items()):
        payments: dict = {}
        rates: dict = {}
        taxes = {"outputCgst": 0, "outputSgst": 0, "outputIgst": 0, "outputCess": 0}
        round_off = delivery = 0
        for sale in chosen:
            ledger = _payment_ledger(sale["paymentMethod"], ledgers)
            payments[ledger] = payments.get(ledger, 0) + sale["totalAmount"]
            for line in sale["rateLines"]:
                ledger = _sales_ledger(line["ratePercent"], ledgers)
                rates[ledger] = rates.get(ledger, 0) + line["taxableValue"]
            for key, field in zip(taxes, ("cgstAmount", "sgstAmount", "igstAmount",
                                          "cessAmount")):
                taxes[key] += sale[field]
            round_off += sale["roundOffAmount"]
            delivery += sale["deliveryCharge"] - sale["deliveryGstAmount"]
        entries = [_entry(k, -abs(v), True) for k, v in payments.items()]
        entries += [_entry(k, abs(v), False) for k, v in rates.items()]
        entries += [_entry(ledgers[k], abs(v), False) for k, v in taxes.items() if v]
        if delivery:
            entries.append(_entry(ledgers["deliveryIncomeLedger"], abs(delivery), False))
        if round_off:
            entries.append(_entry(ledgers["roundOff"], round_off))
        out.append(_voucher(
            "Sales", day, f"{label}-{day.replace('-', '')}",
            f"Pharmacy day summary — {label} — {day} ({len(chosen)} bill(s))", entries))
    return out


def unbalanced(vouchers: list) -> list:
    return [v["number"] for v in vouchers
            if abs(_cents(sum(e["amount"] for e in v["entries"]))) >= 0.005]


def _escape(value) -> str:
    text = "" if value is None else str(value)
    for raw, safe in (("&", "&amp;"), ("<", "&lt;"), (">", "&gt;"), ('"', "&quot;"),
                      ("'", "&apos;")):
        text = text.replace(raw, safe)
    return text


def _voucher_xml(voucher: dict) -> str:
    kind, day = _escape(voucher["type"]), _escape(voucher["date"])
    lines = [
        f'      <VOUCHER VCHTYPE="{kind}" ACTION="Create" OBJVIEW="Accounting Voucher View">',
        f"        <DATE>{day}</DATE>", f"        <EFFECTIVEDATE>{day}</EFFECTIVEDATE>",
        f"        <VOUCHERTYPENAME>{kind}</VOUCHERTYPENAME>",
        f"        <VOUCHERNUMBER>{_escape(voucher['number'])}</VOUCHERNUMBER>"]
    if voucher["party"]:
        lines.append(f"        <PARTYLEDGERNAME>{_escape(voucher['party'])}</PARTYLEDGERNAME>")
    if voucher["narration"]:
        lines.append(f"        <NARRATION>{_escape(voucher['narration'])}</NARRATION>")
    for entry in voucher["entries"]:
        lines += [
            "        <ALLLEDGERENTRIES.LIST>",
            f"          <LEDGERNAME>{_escape(entry['ledger'])}</LEDGERNAME>",
            f"          <ISDEEMEDPOSITIVE>{'Yes' if entry['debit'] else 'No'}</ISDEEMEDPOSITIVE>",
            f"          <AMOUNT>{_fixed(_cents(entry['amount']))}</AMOUNT>",
            "        </ALLLEDGERENTRIES.LIST>"]
    return "\n".join([*lines, "      </VOUCHER>"])


def xml(vouchers: list, company: str) -> str:
    return "\n".join([
        '<?xml version="1.0" encoding="UTF-8"?>', "<ENVELOPE>", "  <HEADER>",
        "    <TALLYREQUEST>Import Data</TALLYREQUEST>", "  </HEADER>", "  <BODY>",
        "    <IMPORTDATA>", "      <REQUESTDESC>", "        <REPORTNAME>Vouchers</REPORTNAME>",
        "        <STATICVARIABLES>",
        f"          <SVCURRENTCOMPANY>{_escape(company)}</SVCURRENTCOMPANY>",
        "        </STATICVARIABLES>", "      </REQUESTDESC>", "      <REQUESTDATA>",
        *map(_voucher_xml, vouchers),
        "      </REQUESTDATA>", "    </IMPORTDATA>", "  </BODY>", "</ENVELOPE>", ""])


def csv(vouchers: list) -> str:
    def quote(value):
        return '"' + str("" if value is None else value).replace('"', '""') + '"'

    rows = [["Voucher Date", "Voucher Type", "Voucher Number", "Party Ledger", "Reference",
             "Narration", "Ledger Name", "Debit", "Credit"]]
    for voucher in vouchers:
        day = re.sub(r"^(\d{4})(\d\d)(\d\d)$", r"\1-\2-\3", voucher["date"])
        for entry in voucher["entries"]:
            amount = entry["amount"]
            rows.append([day, voucher["type"], voucher["number"], voucher["party"] or "", "",
                         voucher["narration"], entry["ledger"],
                         _fixed(abs(amount)) if amount < 0 else "",
                         _fixed(amount) if amount > 0 else ""])
    return "﻿" + "\r\n".join(",".join(map(quote, row)) for row in rows) + "\r\n"
