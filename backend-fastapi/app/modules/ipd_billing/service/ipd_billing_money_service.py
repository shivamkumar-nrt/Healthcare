"""ipd-billing.ts, ipd-corporate.ts and ipd-packages.ts: the arithmetic of a stay's account."""

from datetime import date, timedelta

from app.core import ipd_second as db
from app.modules.ipd_billing.entity.ipd_billing_entity import COVERABLE, PACKAGE_SOURCE, TOLERANCE  # noqa: F401
from app.modules.procedure_catalog.service.procedure_catalog_service import round2


def add_days(day: str, days: int) -> str:
    return (date.fromisoformat(str(day)[:10]) + timedelta(days=days)).isoformat()


def line_amounts(qty: float, rate: float, gst: float) -> tuple[float, float, float]:
    """(amount, tax, total)."""
    amount = round2(qty * rate)
    tax = round2(amount * gst / 100)
    return amount, tax, round2(amount + tax)


def reconcile(desired: list[dict], existing: list[dict]) -> tuple[list, list]:
    """reconcileCharges: ((sourceKey, baseKey) to post, ids to reverse)."""
    def base(key):
        return key.split("#")[0]

    def revision(key):
        parts = key.split("#")
        return int(parts[1]) if len(parts) > 1 else 1

    post, reverse = [], []
    live = [c for c in existing if not c["reversed"]]
    wanted = {d["key"] for d in desired}
    for want in desired:
        found = sorted((c for c in live if base(c["sourceKey"]) == want["key"]),
                       key=lambda c: -revision(c["sourceKey"]))
        if not found:
            post.append((want["key"], want["key"]))
            continue
        current = found[0]
        same = round2(current["rate"]) == round2(want["rate"]) and current["qty"] == want["qty"]
        if same or current["billed"]:
            continue
        highest = max([1, *(revision(c["sourceKey"]) for c in existing
                            if base(c["sourceKey"]) == want["key"])])
        reverse.append(current["id"])
        post.append((f"{want['key']}#{highest + 1}", want["key"]))
    reverse += [c["id"] for c in live
                if base(c["sourceKey"]) not in wanted and not c["billed"]]
    return post, reverse


def payment_status(net: float, paid: float) -> str:
    if paid <= 0:
        return "Unpaid"
    return "Paid" if paid + TOLERANCE >= net else "Part paid"


def deposit_balance(entries: list[tuple[str, float]], used: float) -> float:
    return round2(sum(a if kind == "Deposit" else -a for kind, a in entries) - used)


def split_bill(net: float, cover_limit: float | None, covered: float) -> tuple[float, float]:
    """(corporate share, patient share)."""
    net = round2(net)
    if net <= 0:
        return 0, net
    if cover_limit is None:
        return net, 0
    corporate = round2(min(net, max(0, round2(cover_limit - covered))))
    return corporate, round2(net - corporate)


def payer_dues(patient_share: float, corporate_share: float, cancelled: bool,
               payments: list[tuple[str, float]]) -> dict:
    patient = round2(sum(a for p, a in payments if p == "Patient"))
    corporate = round2(sum(a for p, a in payments if p == "Corporate"))
    return {
        "patientPaid": db.num(patient),
        "corporatePaid": db.num(corporate),
        "patientDue": 0 if cancelled else db.num(max(0, round2(patient_share - patient))),
        "corporateDue": 0 if cancelled else db.num(max(0, round2(corporate_share - corporate))),
    }


def payer_payment_problem(payer: str, method: str, amount: float, payer_type: str,
                          dues: dict) -> str | None:
    company = payer == "Corporate"
    if company:
        if payer_type != "Corporate":
            return "This bill is not addressed to a company"
        if method == "Deposit":
            return "A company cannot pay from the patient’s deposit"
    due = dues["corporateDue" if company else "patientDue"]
    who = "the company" if company else "the patient"
    if due <= TOLERANCE:
        return f"Nothing is due from {who} on this bill"
    if amount > due + TOLERANCE:
        return f"Only {db.fixed(due)} is due from {who} on this bill"
    return None


def days_overdue(due: str | None, today: str) -> int:
    if not due:
        return 0
    return max(0, (date.fromisoformat(today) - date.fromisoformat(str(due)[:10])).days)


def is_covered(line: dict, included: list, last_day: str | None) -> bool:
    if line["sourceType"] == PACKAGE_SOURCE or line["chargeType"] in ("Package", "PackageCover"):
        return False
    if line["chargeType"] not in included:
        return False
    return last_day is None or str(line["serviceDate"]) <= last_day


def package_last_day(first_day: str, included_days: int | None) -> str | None:
    return None if included_days is None else add_days(first_day, max(1, included_days) - 1)


def package_deviation(lines: list[dict], included: list, last_day: str | None, price: float,
                      gst: float) -> dict:
    total = line_amounts(1, price, gst)[2]
    covered = excluded = beyond = 0.0
    extra_days = set()
    for line in lines:
        if (line["sourceType"] == PACKAGE_SOURCE
                or line["chargeType"] in ("Package", "PackageCover")):
            continue
        gross = float(line["amount"]) + float(line["taxAmount"])
        if is_covered(line, included, last_day):
            covered += gross
        elif line["chargeType"] not in included:
            excluded += gross
        else:
            beyond += gross
            if line["chargeType"] == "Bed" and float(line["amount"]) > 0:
                extra_days.add(str(line["serviceDate"]))
    covered, excluded, beyond = round2(covered), round2(excluded), round2(beyond)
    variance = round2(covered - total)
    return {
        "packageTotal": db.num(total), "coveredTotal": db.num(covered),
        "variance": db.num(variance), "overrun": variance > 0,
        "excludedTotal": db.num(excluded), "beyondDaysTotal": db.num(beyond),
        "extraBedDays": len(extra_days),
        "billableTotal": db.num(round2(total + excluded + beyond)),
    }


def deviation_warnings(name: str, deviation: dict, included_days: int | None) -> list[str]:
    warnings = []
    if deviation["overrun"]:
        warnings.append(
            f"Package overrun: the services covered by \"{name}\" are worth"
            f" ₹{db.inr(deviation['coveredTotal'])} against a package of"
            f" ₹{db.inr(deviation['packageTotal'])} (₹{db.inr(deviation['variance'])} over)."
            " The patient pays the package price; review the case.")
    days = deviation["extraBedDays"]
    if days > 0 and included_days is not None:
        warnings.append(
            f"The stay has run {days} day{'' if days == 1 else 's'} past the {included_days} the"
            " package includes. Those days are billed on top of the package.")
    return warnings
