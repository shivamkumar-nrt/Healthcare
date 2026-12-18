"""pharmacy.gstr.ts: the return tables, built from already-loaded documents."""

import re

from app.core.pharmacy_values import locale_key, round2

_TAXES = ("igst", "cgst", "sgst", "cess")
_GSTIN = re.compile(r"\d{2}[A-Z0-9]{13}")


def add(row: dict, source: dict, keys: tuple, sign: int = 1) -> None:
    for key in keys:
        row[key] = round2(row[key] + (source.get(key) or 0) * sign)


def by_rate(lines: list) -> list:
    rates: dict = {}
    for line in lines:
        row = rates.setdefault(line["ratePercent"], {
            "ratePercent": line["ratePercent"], "taxableValue": 0,
            **dict.fromkeys(_TAXES, 0)})
        add(row, line, ("taxableValue", *_TAXES))
    return sorted(rates.values(), key=lambda r: r["ratePercent"])


def b2b(invoices: list) -> list:
    buyers: dict = {}
    for invoice in invoices:
        if not invoice["buyerGstin"]:
            continue
        gstin = invoice["buyerGstin"].strip().upper()
        row = buyers.setdefault(gstin, {"buyerGstin": gstin, "buyerName": invoice["buyerName"],
                                        "invoices": []})
        row["invoices"].append({
            "invoiceNumber": invoice["invoiceNumber"], "invoiceDate": invoice["invoiceDate"],
            "invoiceValue": round2(invoice["invoiceValue"]),
            "placeOfSupply": invoice["placeOfSupplyStateCode"], "reverseCharge": "N",
            "invoiceType": "Regular", "items": by_rate(invoice["lines"])})
    return sorted(buyers.values(), key=lambda r: locale_key(r["buyerGstin"]))


def b2cs(invoices: list) -> list:
    rows: dict = {}
    for invoice in invoices:
        if invoice["buyerGstin"]:
            continue
        place = invoice["placeOfSupplyStateCode"]
        for rate in by_rate(invoice["lines"]):
            supply = "INTER" if invoice["isInterState"] else "INTRA"
            row = rows.setdefault((supply, place or "", rate["ratePercent"]), {
                "supplyType": supply, "placeOfSupply": place,
                "ratePercent": rate["ratePercent"], "taxableValue": 0, **dict.fromkeys(_TAXES, 0)})
            add(row, rate, ("taxableValue", *_TAXES))
    return sorted(rows.values(),
                  key=lambda r: (locale_key(r["placeOfSupply"] or ""), r["ratePercent"]))


def hsn(invoices: list, digits: int, describe) -> list:
    digits = max(2, digits)
    rows: dict = {}
    for invoice in invoices:
        for line in invoice["lines"]:
            code = ((line["hsnCode"] or "").strip() or "UNCLASSIFIED")[:digits]
            rate = line["ratePercent"]
            row = rows.get((code, rate))
            if not row:
                row = rows[(code, rate)] = {
                    "hsnCode": code, "description": describe(code),
                    "uqc": (line.get("uqc") or "").strip() or "NOS", "totalQty": 0,
                    "totalValue": 0, "taxableValue": 0, "ratePercent": rate,
                    **dict.fromkeys(_TAXES, 0), "items": {}}
            label = (line.get("description") or "").strip() or "Unnamed item"
            item = row["items"].setdefault(label, {
                "name": label, "qty": 0, "salesUnitLabel": None, "purchaseUnitLabel": None,
                "unitsPerPurchaseUnit": 1, "taxableValue": 0, "tax": 0, "totalValue": 0})
            item["qty"] = round2(item["qty"] + line["qty"])
            sales_unit = (line.get("salesUnitLabel") or "").strip() or None
            if not item["salesUnitLabel"] and sales_unit:
                item["purchaseUnitLabel"] = (line.get("purchaseUnitLabel") or "").strip() or None
                item["unitsPerPurchaseUnit"] = max(1, line.get("unitsPerPurchaseUnit") or 1)
            item["salesUnitLabel"] = item["salesUnitLabel"] or sales_unit
            item["taxableValue"] = round2(item["taxableValue"] + line["taxableValue"])
            item["tax"] = round2(item["tax"] + line["igst"] + line["cgst"] + line["sgst"]
                                 + line["cess"])
            item["totalValue"] = round2(item["totalValue"] + line["totalAmount"])
            row["totalQty"] = round2(row["totalQty"] + line["qty"])
            row["totalValue"] = round2(row["totalValue"] + line["totalAmount"])
            add(row, line, ("taxableValue", *_TAXES))
    for row in rows.values():
        if not row["description"] and len(row["items"]) == 1:
            row["description"] = next(iter(row["items"]))
        row["items"] = sorted(row["items"].values(),
                              key=lambda i: (-i["taxableValue"], locale_key(i["name"])))
    return sorted(rows.values(), key=lambda r: (locale_key(r["hsnCode"]), r["ratePercent"]))


def document_series(documents: list) -> list:
    """`documents` are (nature, serial) pairs."""
    natures: dict = {}
    for nature, serial in documents:
        natures.setdefault(nature, []).append(serial)
    out = []
    for nature, serials in natures.items():
        ordered = sorted(serials, key=locale_key)
        out.append({"natureOfDocument": nature, "fromSerial": ordered[0], "toSerial": ordered[-1],
                    "totalNumber": len(ordered), "cancelled": 0})
    return sorted(out, key=lambda r: locale_key(r["natureOfDocument"]))


def credit_debit_notes(notes: list) -> tuple[list, list]:
    def row(note):
        return {"buyerGstin": note["buyerGstin"], "buyerName": note["buyerName"],
                "noteNumber": note["invoiceNumber"], "noteDate": note["invoiceDate"],
                "noteType": "C", "originalInvoiceNumber": note["originalInvoiceNumber"],
                "originalInvoiceDate": note["originalInvoiceDate"],
                "placeOfSupply": note["placeOfSupplyStateCode"],
                "noteValue": round2(note["invoiceValue"]), "items": by_rate(note["lines"])}
    return ([row(n) for n in notes if n["buyerGstin"]],
            [row(n) for n in notes if not n["buyerGstin"]])


def summary_3b(invoices: list, notes: list, purchases: list) -> dict:
    taxable = {"taxableValue": 0, **dict.fromkeys(_TAXES, 0)}
    nil = {"taxableValue": 0}
    for sign, documents in ((1, invoices), (-1, notes)):
        for document in documents:
            for line in document["lines"]:
                if line["ratePercent"] == 0:
                    add(nil, line, ("taxableValue",), sign)
                else:
                    add(taxable, line, ("taxableValue", *_TAXES), sign)
    credit = dict.fromkeys(_TAXES, 0)
    for purchase in purchases:
        if purchase["itcEligible"]:
            add(credit, purchase, _TAXES)
    return {"outwardTaxable": taxable, "outwardNilRatedExempt": nil, "eligibleItc": credit,
            "netPayable": {k: round2(max(0, taxable[k] - credit[k])) for k in _TAXES}}


def itc_eligibility(gstin: str | None) -> dict:
    if _GSTIN.fullmatch((gstin or "").strip().upper()):
        return {"itcEligible": True, "itcIneligibleReason": None}
    return {"itcEligible": False, "itcIneligibleReason":
            "Supplier has no GSTIN on record: an unregistered supplier passes on no input credit."}


def register(rows: list) -> dict:
    ordered = sorted(rows, key=lambda r: (locale_key(r["supplierGstin"] or ""),
                                          locale_key(r["invoiceNumber"] or "")))

    def total(chosen):
        out = {"taxableValue": 0, **dict.fromkeys(_TAXES, 0), "totalAmount": 0}
        for row in chosen:
            add(out, row, tuple(out))
        return out
    return {"rows": ordered, "totals": total(ordered),
            "itcTotals": total([r for r in ordered if r["itcEligible"]])}
