"""GST, discount and interval arithmetic for advised plans and their invoices."""

import math
import re
import sys

from app.modules.patient_journey.entity.patient_journey_entity import DIRECTOR_SPECIAL, DISCOUNT_CAPS  # noqa: F401
from app.modules.patient_journey.service.patient_journey_common_service import fixed


def round2(value: float) -> float:
    return math.floor((value + sys.float_info.epsilon) * 100 + 0.5) / 100


def _amount(value) -> float:
    value = float(value or 0)
    return max(0.0, value) if math.isfinite(value) else 0.0


def gst(price, percent, treatment: str | None = None) -> dict:
    """calculateServiceGst on a price that excludes tax."""
    price = _amount(price)
    rate = 0.0 if treatment == "exempt" else _amount(percent)
    if rate == 0:
        return {"tax": 0.0, "half": 0.0, "total": round2(price), "rate": 0.0}
    half = round2(price * rate / 100 / 2)
    return {"tax": round2(half * 2), "half": half, "total": round2(round2(price) + half * 2),
            "rate": rate}


def discount_cap(payment_plan: str | None) -> int:
    return DISCOUNT_CAPS.get((payment_plan or "").strip(), 10)


def interval_days(item: dict) -> int | None:
    days = item.get("intervalDays") or 0
    if days > 0:
        return int(days)
    weeks = item.get("intervalWeeks") or 0
    return int(weeks) * 7 if weeks > 0 else None


def validity_months(validity: str | None) -> int:
    match = re.search(r"\d+", validity or "")
    months = int(match[0]) if match else 0
    return months if months > 0 else 12


def totals(items: list, pricing: dict | None, discount_percent) -> dict:
    """GST per line at its own rate; a package-priced plan is taxed on the package."""
    discount = float(discount_percent or 0)
    if pricing:
        discount = min(max(discount, 0.0), 100.0)
        subtotal = round2(_amount(pricing.get("packageSubtotal")))
        net = round2(subtotal * (1 - discount / 100))
        tax = gst(net, pricing.get("gstPercent"))["tax"]
    else:
        factor = 1 - discount / 100
        net = tax = 0.0
        for item in items:
            line = round2(item["sessions"] * item["rate"] * factor)
            charged = gst(line, item.get("gstPercent"), item.get("taxTreatment") or "exempt")
            net = round2(net + line)
            tax = round2(tax + charged["tax"])
        subtotal = round2(sum(i["sessions"] * i["rate"] for i in items))
    return {"subtotal": subtotal, "discountAmount": round2(subtotal - net), "net": net,
            "payable": round2(net + tax)}


def _paise(value) -> int:
    return math.floor(float(value or 0) * 100 + 0.5)


def tax_invoice(items: list[dict], discount) -> dict:
    """applyInvoiceTax: fills each line's tax columns and returns the invoice's sums."""
    amounts = [max(0, _paise(i["amount"])) for i in items]
    subtotal = sum(amounts)
    off = min(subtotal, max(0, _paise(discount)))
    shares = [0] * len(amounts)
    if subtotal > 0 and off > 0:
        exact = [a * off / subtotal for a in amounts]
        shares = [math.floor(e) for e in exact]
        order = sorted(range(len(exact)), key=lambda n: (shares[n] - exact[n], n))
        for index in order[:off - sum(shares)]:
            shares[index] += 1
    tax_paise = 0
    for item, amount, share in zip(items, amounts, shares, strict=True):
        taxable = (amount - share) / 100
        charged = gst(taxable, item["gstPercent"], item["taxTreatment"])
        tax_paise += _paise(charged["half"]) * 2
        item.update(gstPercent=fixed(charged["rate"]), taxableAmount=fixed(taxable),
                    cgstAmount=fixed(charged["half"]), sgstAmount=fixed(charged["half"]))
    total = (subtotal - off + tax_paise) / 100
    return {"subtotal": fixed(subtotal / 100), "discount": fixed(off / 100),
            "tax": fixed(tax_paise / 100), "total": total}


def rupees(value) -> str:
    """formatNoticeAmount in INR: en-IN digit grouping."""
    whole, paise = fixed(abs(float(value or 0))).split(".")
    head, tail = whole[:-3], whole[-3:]
    head = re.sub(r"(?<=\d)(?=(\d\d)+$)", ",", head)
    sign = "-" if float(value or 0) < 0 else ""
    return f"Rs. {sign}{head + ',' if head else ''}{tail}.{paise}"
