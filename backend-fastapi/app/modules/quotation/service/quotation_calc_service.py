"""Quotation money maths (service helper). Port of quotation-calc.util.ts and formatNoticeAmount."""

import math
import sys


def number(value: float):
    """As JavaScript serialises it: a whole number carries no decimal point."""
    value = float(value)
    return int(value) if value.is_integer() else value


def round2(value: float) -> float:
    return math.floor((value + sys.float_info.epsilon) * 100 + 0.5) / 100


def _positive(value) -> float:
    return value if value > 0 else 0


def item_amounts(sittings, rate, discount_type: str, discount_value, gst_percent) -> dict:
    gross = round2(_positive(sittings) * _positive(rate))
    raw = (gross * min(_positive(discount_value), 100)) / 100 \
        if discount_type == "percent" else _positive(discount_value)
    discount = round2(min(raw, gross))
    taxable = round2(gross - discount)
    gst = round2((taxable * _positive(gst_percent)) / 100)
    return {"gross": gross, "discount": discount, "taxable": taxable, "gst": gst,
            "final": round2(taxable + gst)}


def summary(items: list, amount_paid) -> dict:
    def total(key):
        running = 0.0
        for item in items:
            running += item[key]
        return round2(running)

    final = total("final")
    paid = round2(_positive(amount_paid))
    return {"subtotal": total("gross"), "totalDiscount": total("discount"),
            "taxable": total("taxable"), "gstAmount": total("gst"), "finalPayable": final,
            "amountPaid": paid, "balance": round2(max(final - paid, 0))}


def rupees(amount) -> str:
    """`1500000` -> `Rs. 15,00,000.00` (en-IN grouping)."""
    whole, fraction = f"{float(amount or 0):.2f}".split(".")
    sign, whole = ("-", whole[1:]) if whole.startswith("-") else ("", whole)
    head, tail = whole[:-3], whole[-3:]
    groups = []
    while head:
        groups.insert(0, head[-2:])
        head = head[:-2]
    return f"Rs. {sign}{','.join([*groups, tail])}.{fraction}"
