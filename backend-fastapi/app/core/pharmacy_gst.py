"""pharmacy.gst.ts and pharmacy.delivery-tax.ts: the money arithmetic of a bill."""

import math
import re

from app.core.pharmacy_values import js_round, round2


def _pos(value) -> float:
    n = float(value or 0)
    return max(0.0, n) if math.isfinite(n) else 0.0


def resolve_rate(rates: list, on_date: str) -> dict | None:
    applicable = sorted((r for r in rates if r["effectiveFrom"] <= on_date),
                        key=lambda r: r["effectiveFrom"], reverse=True)
    return applicable[0] if applicable else None


def apportion(values: list, total_discount) -> list:
    discount = round2(_pos(total_discount))
    total = sum(_pos(v) for v in values)
    if discount <= 0 or total <= 0:
        return [0 for _ in values]
    if discount >= total:
        return [round2(_pos(v)) for v in values]
    shares = [round2(_pos(v) / total * discount) for v in values]
    remainder = round2(discount - sum(shares))
    if remainder != 0:
        largest = 0
        for i in range(1, len(values)):
            if _pos(values[i]) > _pos(values[largest]):
                largest = i
        shares[largest] = round2(shares[largest] + remainder)
    return shares


def gst_line(line: dict, inter_state: bool) -> dict:
    qty = max(0, float(line["qty"] or 0))
    unit = _pos(line["unitPrice"])
    gross = round2(unit * qty)
    discount = min(gross, round2(_pos(line.get("discountAmount"))))
    net = round2(gross - discount)
    rate = _pos(line.get("ratePercent"))
    cess = _pos(line.get("cessPercent"))
    base = {"lineId": line["lineId"], "hsnCode": line["hsnCode"], "qty": qty, "unitPrice": unit,
            "grossAmount": gross, "discountAmount": discount}
    if rate == 0 and cess == 0:
        return {**base, "taxableValue": net, "ratePercent": 0, "cgst": 0, "sgst": 0, "igst": 0,
                "cessAmount": 0, "taxAmount": 0, "lineTotal": net}
    inclusive = line.get("priceIncludesGst")
    taxable = round2(net / (1 + (rate + cess) / 100)) if inclusive else net
    cess_amount = round2(taxable * cess / 100)
    cgst = sgst = igst = 0
    if inter_state:
        igst = round2(taxable * rate / 100)
    else:
        cgst = sgst = round2(taxable * rate / 100 / 2)
    tax = round2(cgst + sgst + igst + cess_amount)
    if inclusive:
        taxable = round2(net - tax)
    return {**base, "taxableValue": taxable, "ratePercent": rate, "cgst": cgst, "sgst": sgst,
            "igst": igst, "cessAmount": cess_amount, "taxAmount": tax,
            "lineTotal": round2(taxable + tax)}


def mrp_safe(selling, mrp, rate, cess, inclusive: bool) -> tuple:
    """(unit price, price includes GST)."""
    selling, mrp = _pos(selling), _pos(mrp)
    if inclusive:
        return (mrp if mrp > 0 and selling > mrp else selling), True
    if mrp > 0 and round2(selling * (1 + (_pos(rate) + _pos(cess)) / 100)) > mrp:
        return mrp, True
    return selling, False


def rupee_within(amount: float, ceiling=None) -> float:
    rounded = js_round(amount)
    if ceiling is not None and math.isfinite(ceiling) and rounded > ceiling:
        return max(0, math.floor(amount))
    return rounded


def invoice(lines: list, inter_state: bool, bill_discount=0, to_rupee: bool = True,
            ceiling=None) -> dict:
    gross = [round2(_pos(x["unitPrice"]) * max(0, float(x["qty"] or 0))) for x in lines]
    net = [round2(max(0, g - _pos(x.get("discountAmount")))) for g, x in zip(gross, lines)]
    shares = apportion(net, bill_discount)
    computed = [gst_line({**x, "discountAmount": round2(_pos(x.get("discountAmount")) + s)},
                         inter_state) for x, s in zip(lines, shares)]

    def total(key):
        return round2(sum(x[key] for x in computed))

    out = {"lines": computed, "grossAmount": total("grossAmount"),
           "discountAmount": total("discountAmount"), "taxableValue": total("taxableValue"),
           "cgst": total("cgst"), "sgst": total("sgst"), "igst": total("igst"),
           "cessAmount": total("cessAmount")}
    out["taxAmount"] = round2(out["cgst"] + out["sgst"] + out["igst"] + out["cessAmount"])
    out["subTotal"] = round2(out["taxableValue"] + out["taxAmount"])
    out["invoiceTotal"] = rupee_within(out["subTotal"], ceiling) if to_rupee else out["subTotal"]
    out["roundOff"] = round2(out["invoiceTotal"] - out["subTotal"])
    out["isInterState"] = inter_state
    return out


def delivery_tax(charge, percent, inter_state: bool) -> dict:
    gross = js_round(_pos(charge) * 100) / 100
    percent = _pos(percent)
    zero = {"percent": percent, "cgst": 0, "sgst": 0, "igst": 0, "amount": 0}
    if gross == 0 or percent == 0:
        return {**zero, "percent": 0}
    taxable = js_round(gross * 100 / (100 + percent) * 100) / 100
    amount = js_round((gross - taxable) * 100) / 100
    if inter_state:
        return {**zero, "igst": amount, "amount": amount}
    paise = int(js_round(amount * 100))
    return {**zero, "cgst": (paise - paise // 2) / 100, "sgst": (paise // 2) / 100,
            "amount": amount}


def financial_year(iso_date: str) -> str:
    year, month = int(iso_date[:4]), int(iso_date[5:7])
    start = year if month >= 4 else year - 1
    return f"{start}-{(start + 1) % 100:02d}"


def state_code(value) -> str | None:
    digits = re.sub(r"[^0-9]", "", str(value or ""))
    return digits[:2] if len(digits) >= 2 else None


def state_from_gstin(gstin) -> str | None:
    value = str(gstin or "").strip()
    return value[:2] if re.match(r"[0-9]{2}", value) else None


def inter_state(supplier, buyer) -> bool:
    a, b = state_code(supplier), state_code(buyer)
    return bool(a and b and a != b)


def identity_problem(profile: dict | None) -> str | None:
    if profile and (profile.get("gstin") or "").strip():
        return None
    if profile:
        return ("This branch has no GSTIN in its billing identity, so it cannot issue a tax "
                "invoice. Add the GSTIN under Settings → Billing identity.")
    return ("This branch has no billing identity (GSTIN, address, drug licence), so it cannot "
            "issue a tax invoice. Set it up under Settings → Billing identity.")


def hsn_summary(lines: list) -> list:
    """buildHsnSummary, over gst_line-shaped rows."""
    groups: dict = {}
    for line in lines:
        hsn = (line["hsnCode"] or "").strip() or "UNCLASSIFIED"
        row = groups.setdefault((hsn, line["ratePercent"]), {
            "hsnCode": hsn, "ratePercent": line["ratePercent"], "qty": 0, "taxableValue": 0,
            "cgst": 0, "sgst": 0, "igst": 0, "cessAmount": 0, "totalAmount": 0})
        row["qty"] += line["qty"]
        for key in ("taxableValue", "cgst", "sgst", "igst", "cessAmount"):
            row[key] = round2(row[key] + line[key])
        row["totalAmount"] = round2(row["totalAmount"] + line["lineTotal"])
    return sorted(groups.values(), key=lambda r: (r["hsnCode"], r["ratePercent"]))


_ONES = ("", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
         "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen",
         "Eighteen", "Nineteen")
_TENS = ("", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety")


def _two(n: int) -> str:
    return _ONES[n] if n < 20 else _TENS[n // 10] + (f" {_ONES[n % 10]}" if n % 10 else "")


def _three(n: int) -> str:
    return " ".join(p for p in (f"{_ONES[n // 100]} Hundred" if n // 100 else "",
                                _two(n % 100) if n % 100 else "") if p)


def amount_in_words(amount) -> str:
    value = abs(int(js_round(float(amount or 0))))
    if value == 0:
        return "Zero Rupees Only"
    parts = []
    crore, lakh = value // 10_000_000, value % 10_000_000 // 100_000
    thousand, rest = value % 100_000 // 1000, value % 1000
    if crore:
        parts.append(f"{_three(crore)} Crore")
    if lakh:
        parts.append(f"{_three(lakh)} Lakh")
    if thousand:
        parts.append(f"{_three(thousand)} Thousand")
    if rest:
        parts.append(_three(rest))
    prefix = "Minus " if float(amount or 0) < 0 else ""
    return f"{prefix}{' '.join(parts)} Rupees Only"


def invoice_terms(profile: dict | None) -> str:
    profile = profile or {}
    own = (profile.get("invoiceTerms") or "").strip()
    if own:
        return own
    place = (profile.get("city") or "").strip() or (profile.get("state") or "").strip()
    return "\n".join((
        "1. Goods once sold will not be taken back or exchanged, except as the law permits.",
        "2. Please check the medicine, batch and expiry date before leaving the counter.",
        "3. Prescription medicines are dispensed only against a valid prescription.",
        f"4. Subject to {place} jurisdiction." if place else "4. Subject to local jurisdiction."))
