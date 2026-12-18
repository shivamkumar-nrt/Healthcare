"""pharmacy.purchase-matching.ts: order, goods receipt and supplier bill, matched.

Pure: the service loads bounded, tenant-filtered documents and hands them here.
"""

import math
import re

from app.core.pharmacy_values import locale_key, round2

from app.modules.pharmacy_reconciliation.entity.pharmacy_reconciliation_entity import (  # noqa: F401
    DEFAULT_AMOUNT,
    DEFAULT_PERCENT,
    STATUSES,
)


def num(value) -> float:
    try:
        n = float(value if value is not None else 0)
    except (TypeError, ValueError):
        return 0.0
    return n if math.isfinite(n) else 0.0


def normalise_invoice_no(value) -> str:
    """The same paper however it was typed: upper case, no whitespace, `/` or `-`."""
    return re.sub(r"[\s/-]+", "", (value or "").strip().upper())


def within_tolerance(difference: float, base: float, tolerance: dict) -> bool:
    """`|difference| <= max(amount, percent of base)`, edges included."""
    allowed = max(tolerance["amount"], abs(base) * tolerance["percent"] / 100)
    return abs(round2(difference)) <= allowed + 1e-9


class Components:
    """Union-find over document keys."""

    def __init__(self):
        self.parent: dict = {}

    def add(self, key):
        self.parent.setdefault(key, key)

    def find(self, key):
        self.add(key)
        root = key
        while self.parent[root] != root:
            root = self.parent[root]
        node = key
        while node != root:
            following = self.parent[node]
            self.parent[node] = root
            node = following
        return root

    def union(self, a, b):
        root_a, root_b = self.find(a), self.find(b)
        if root_a != root_b:
            self.parent[root_b] = root_a

    def groups(self) -> list:
        by_root: dict = {}
        for key in list(self.parent):
            by_root.setdefault(self.find(key), []).append(key)
        return list(by_root.values())


def _grn_tax(grn: dict, po_lines: dict) -> dict:
    """Each line's value at the GST rate its order line agreed; no order line, no check."""
    expected, unverifiable = 0.0, False
    for line in grn["items"]:
        found = po_lines.get(f"{grn['purchaseOrderId']}::{line['medicineId']}") \
            if grn["purchaseOrderId"] else None
        if not found:
            unverifiable = True
            continue
        expected += num(line["amount"]) * found["gstPercent"] / 100
    return {"expectedTax": round2(expected), "taxUnverifiable": unverifiable}


def _order_lines(po: dict) -> dict:
    """An order's lines per item; an item listed twice is one line at its average rate."""
    by_item: dict = {}
    for item in po["items"]:
        entry = by_item.get(item["medicineId"])
        if entry is None:
            entry = by_item[item["medicineId"]] = {
                "medicineName": item["medicineName"], "purchaseUnitLabel": None,
                "salesUnitLabel": None, "unitsPerPurchaseUnit": None, "qty": 0.0, "value": 0.0,
                "gstPercent": num(item["gstPercent"])}
        if entry["purchaseUnitLabel"] is None:
            entry["purchaseUnitLabel"] = item.get("purchaseUnitLabel") or None
        if entry["salesUnitLabel"] is None:
            entry["salesUnitLabel"] = item.get("salesUnitLabel") or None
        if entry["unitsPerPurchaseUnit"] is None:
            entry["unitsPerPurchaseUnit"] = num(item.get("unitsPerPurchaseUnit")) or None
        entry["qty"] += num(item["qty"])
        entry["value"] += num(item["qty"]) * num(item["unitPrice"])
    return by_item


def _first(*values):
    """`a ?? b ?? c`."""
    return next((v for v in values if v is not None), None)


def _build_lines(pos: list, grns: list, tolerance: dict) -> list:
    po_ids = {po["id"] for po in pos}
    received: dict = {}
    for grn in grns:
        order_id = grn["purchaseOrderId"] if grn["purchaseOrderId"] in po_ids else None
        for line in grn["items"]:
            key = f"{order_id or ''}::{line['medicineId']}"
            entry = received.get(key)
            if entry is None:
                entry = received[key] = {
                    "purchaseOrderId": order_id, "medicineId": line["medicineId"],
                    "medicineName": line["medicineName"], "purchaseUnitLabel": None,
                    "salesUnitLabel": None, "unitsPerPurchaseUnit": None, "qty": 0.0,
                    "free": 0.0, "amount": 0.0}
            if entry["purchaseUnitLabel"] is None:
                entry["purchaseUnitLabel"] = line.get("purchaseUnitLabel") or None
            if entry["salesUnitLabel"] is None:
                entry["salesUnitLabel"] = line.get("salesUnitLabel") or None
            if entry["unitsPerPurchaseUnit"] is None:
                entry["unitsPerPurchaseUnit"] = num(line.get("unitsPerPurchaseUnit")) or None
            entry["qty"] += num(line["chargedQty"])
            entry["free"] += num(line["freeQty"])
            entry["amount"] += num(line["amount"])

    lines: list = []
    seen: set = set()

    def to_line(order_id, medicine_id, name, order):
        key = f"{order_id or ''}::{medicine_id}"
        seen.add(key)
        got = received.get(key)
        received_qty = got["qty"] if got else 0
        received_amount = round2(got["amount"] if got else 0)
        po_rate = round2(order["value"] / order["qty"]) if order and order["qty"] > 0 else None
        grn_rate = round2(received_amount / received_qty) if received_qty > 0 else None
        rate = round2(grn_rate - po_rate) if po_rate is not None and grn_rate is not None \
            else None
        amount = round2(received_amount - received_qty * po_rate) if po_rate is not None else None
        return {
            "purchaseOrderId": order_id, "medicineId": medicine_id,
            "medicineName": got["medicineName"] if got else name,
            "purchaseUnitLabel": _first(order and order["purchaseUnitLabel"],
                                        got and got["purchaseUnitLabel"]),
            "salesUnitLabel": _first(order and order["salesUnitLabel"],
                                     got and got["salesUnitLabel"]),
            "unitsPerPurchaseUnit": max(1, _first(order and order["unitsPerPurchaseUnit"],
                                                  got and got["unitsPerPurchaseUnit"], 1)),
            "orderedQty": order["qty"] if order else 0,
            "receivedQty": received_qty, "freeQty": got["free"] if got else 0,
            "poRate": po_rate, "grnRate": grn_rate,
            "gstPercent": order["gstPercent"] if order else None,
            "receivedAmount": received_amount,
            "expectedTax": round2(received_amount * order["gstPercent"] / 100) if order else None,
            "taxUnverifiable": not order and received_qty > 0,
            "variance": {"qty": (order["qty"] if order else 0) - received_qty if order_id else 0,
                         "rate": rate, "amount": amount},
            "rateFlag": rate is not None and po_rate is not None
            and not within_tolerance(rate, po_rate, {"percent": tolerance["percent"],
                                                     "amount": 0})}

    for po in pos:
        for medicine_id, order in _order_lines(po).items():
            lines.append(to_line(po["id"], medicine_id, order["medicineName"], order))
    for key, got in received.items():
        if key not in seen:
            lines.append(to_line(got["purchaseOrderId"], got["medicineId"],
                                 got["medicineName"], None))
    return lines


def _sum(values) -> float:
    total = 0.0
    for value in values:
        total += value
    return total


def match_purchases(pos: list, grns: list, bills: list, supplier_names: dict,
                    tolerance: dict) -> list:
    """Every match among the documents given, one row per connected set."""
    po_by_id = {po["id"]: po for po in pos}
    grn_by_id = {g["id"]: g for g in grns}
    bill_by_id = {b["id"]: b for b in bills}

    components = Components()
    for grn in grns:
        components.add(f"grn:{grn['id']}")
        if grn["purchaseOrderId"]:
            components.union(f"po:{grn['purchaseOrderId']}", f"grn:{grn['id']}")

    grns_by_invoice: dict = {}
    for grn in grns:
        invoice = normalise_invoice_no(grn["supplierInvoiceNo"])
        if invoice:
            grns_by_invoice.setdefault(f"{grn['supplierId']}::{invoice}", []).append(grn)

    bill_grns: dict = {}
    for bill in bills:
        components.add(f"bill:{bill['id']}")
        if bill["purchaseOrderId"]:
            components.union(f"po:{bill['purchaseOrderId']}", f"bill:{bill['id']}")
        invoice = normalise_invoice_no(bill["supplierBillNo"])
        named = grns_by_invoice.get(f"{bill['supplierId']}::{invoice}", []) if invoice else []
        bill_grns[bill["id"]] = {g["id"] for g in named}
        for grn in named:
            components.union(f"bill:{bill['id']}", f"grn:{grn['id']}")

    po_rates: dict = {}
    for po in pos:
        for medicine_id, line in _order_lines(po).items():
            po_rates[f"{po['id']}::{medicine_id}"] = {"gstPercent": line["gstPercent"]}

    rows: list = []
    for keys in components.groups():
        order_ids = [k[3:] for k in keys if k.startswith("po:")]
        group_pos = [po_by_id[i] for i in order_ids if i in po_by_id]
        group_grns = sorted((grn_by_id[k[4:]] for k in keys
                             if k.startswith("grn:") and k[4:] in grn_by_id),
                            key=lambda g: (locale_key(g["receiptDate"]), locale_key(g["code"])))
        group_bills = sorted((bill_by_id[k[5:]] for k in keys
                              if k.startswith("bill:") and k[5:] in bill_by_id),
                             key=lambda b: (locale_key(b["billDate"]), locale_key(b["code"])))
        if not group_grns and not group_bills:
            continue

        checks = {g["id"]: _grn_tax(g, po_rates) for g in group_grns}
        named_by_bills = set()
        for bill in group_bills:
            named_by_bills |= bill_grns.get(bill["id"], set())
        order_level_bill = any(len(bill_grns.get(b["id"], ())) == 0 for b in group_bills)
        covered = list(group_grns) if order_level_bill \
            else [g for g in group_grns if g["id"] in named_by_bills]
        uncovered = [g for g in group_grns if g not in covered]

        received_value = round2(_sum(num(g["totalValue"]) for g in group_grns))
        covered_value = round2(_sum(num(g["totalValue"]) for g in covered))
        billed_taxable = round2(_sum(num(b["taxableValue"]) for b in group_bills))
        billed_tax = round2(_sum(num(b["cgstAmount"]) + num(b["sgstAmount"])
                                 + num(b["igstAmount"]) + num(b["cessAmount"])
                                 for b in group_bills))
        billed_total = round2(_sum(num(b["totalAmount"]) for b in group_bills))
        expected_tax = round2(_sum(checks[g["id"]]["expectedTax"] for g in group_grns))
        covered_expected = round2(_sum(checks[g["id"]]["expectedTax"] for g in covered))
        tax_unverifiable = any(checks[g["id"]]["taxUnverifiable"] for g in group_grns)
        covered_unverifiable = any(checks[g["id"]]["taxUnverifiable"] for g in covered)

        lines = _build_lines(group_pos, group_grns, tolerance)
        order_short = any(
            line["purchaseOrderId"] is not None and line["variance"]["qty"] > 0
            and (po_by_id.get(line["purchaseOrderId"]) or {}).get("status") != "Cancelled"
            for line in lines)

        tax_diff = round2(billed_tax - covered_expected)
        value_diff = round2(billed_taxable - covered_value)

        def missing_invoice_no(items):
            return any(not normalise_invoice_no(g["supplierInvoiceNo"]) for g in items)

        if not group_grns:
            status = "billWithoutReceipt"
        elif not group_bills:
            status = "noInvoiceNo" if missing_invoice_no(group_grns) else "unbilled"
        elif not within_tolerance(value_diff, covered_value, tolerance):
            status = "overBilled" if value_diff > 0 else "underBilled"
        elif not covered_unverifiable and not within_tolerance(tax_diff, covered_expected,
                                                               tolerance):
            status = "overBilled" if tax_diff > 0 else "underBilled"
        elif uncovered:
            status = "noInvoiceNo" if missing_invoice_no(uncovered) else "unbilled"
        elif order_short:
            status = "partiallyReceived"
        else:
            status = "matched"

        first_po = group_pos[0] if group_pos else None
        supplier_id = (group_grns[0]["supplierId"] if group_grns else
                       group_bills[0]["supplierId"] if group_bills else
                       first_po["supplierId"] if first_po else "")
        dates = sorted([g["receiptDate"] for g in group_grns]
                       + [b["billDate"] for b in group_bills])
        bill_nos = [n for n in ((b["supplierBillNo"] or "").strip() if b["supplierBillNo"]
                                is not None else None for b in group_bills) if n]
        key = (f"po:{first_po['id']}" if first_po else f"grn:{group_grns[0]['id']}"
               if group_grns else f"bill:{group_bills[0]['id']}")
        rows.append({
            "key": key, "supplierId": supplier_id,
            "supplierName": supplier_names.get(supplier_id, "Unknown supplier"),
            "date": dates[-1] if dates else None,
            "purchaseOrderId": first_po["id"] if first_po else (order_ids[0] if order_ids
                                                                 else None),
            "poCode": ", ".join(po["code"] for po in group_pos) if group_pos else None,
            "purchaseOrderIds": order_ids, "grnIds": [g["id"] for g in group_grns],
            "grnCodes": [g["code"] for g in group_grns],
            "billId": group_bills[0]["id"] if group_bills else None,
            "billCode": group_bills[0]["code"] if group_bills else None,
            "supplierBillNo": ", ".join(bill_nos) if bill_nos else None,
            "billIds": [b["id"] for b in group_bills],
            "billCodes": [b["code"] for b in group_bills], "status": status,
            "poValue": round2(_sum(_sum(line["value"] for line in _order_lines(po).values())
                                   for po in group_pos)),
            "receivedValue": received_value, "billedTaxable": billed_taxable,
            "billedTax": billed_tax, "expectedTax": expected_tax, "billedTotal": billed_total,
            "taxUnverifiable": tax_unverifiable,
            "unbilledGrnCodes": [g["code"] for g in uncovered] if group_bills
            else [g["code"] for g in group_grns],
            "variance": {
                "qty": _sum(line["variance"]["qty"] for line in lines),
                "rate": round2(_sum((line["variance"]["amount"] or 0) for line in lines)),
                "tax": round2(billed_tax - expected_tax)
                if group_bills and group_grns and not tax_unverifiable else None,
                "amount": round2(billed_taxable - received_value)},
            "lines": lines})

    rows.sort(key=lambda r: locale_key(r["key"]))
    rows.sort(key=lambda r: locale_key(r["date"] or ""), reverse=True)
    return rows


def summarise_matches(rows: list) -> dict:
    by_status = {s: 0 for s in STATUSES}
    for row in rows:
        by_status[row["status"]] += 1
    return {
        "documents": len(rows), "byStatus": by_status,
        "receivedValue": round2(_sum(r["receivedValue"] for r in rows)),
        "billedTaxable": round2(_sum(r["billedTaxable"] for r in rows)),
        "varianceAmount": round2(_sum(abs(r["variance"]["amount"]) for r in rows
                                      if r["status"] != "matched"))}
