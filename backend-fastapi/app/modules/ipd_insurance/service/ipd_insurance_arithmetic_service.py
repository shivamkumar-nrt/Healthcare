"""Who stands where with the insurer (ipd-insurance.ts)."""

from app.core import ipd_second as db
from app.modules.ipd_billing.service.ipd_billing_money_service import round2

APPROVED = ("APPROVED", "PARTIALLY_APPROVED")
PENDING = ("DRAFT", "SUBMITTED", "UNDER_REVIEW", "QUERY")


def _live(documents: list[dict]) -> list[dict]:
    return [d for d in documents if d["status"] != "CANCELLED"]


def _total(values) -> float:
    return db.num(round2(sum(float(v or 0) for v in values)))


def coverage_position(documents: list[dict]) -> dict:
    """Approvals are summed: an enhancement is a second approval on top of the first."""
    live = _live(documents)
    return {
        "requested": _total(d["requestedAmount"] for d in live),
        "approved": _total(d["approvedAmount"] for d in live if d["status"] in APPROVED),
        "settled": _total(d["settledAmount"] for d in live),
        "pending": sum(d["status"] in PENDING for d in live),
        "rejected": sum(d["status"] in ("REJECTED", "DENIED") for d in live),
        "expired": sum(d["status"] == "EXPIRED" for d in live)}


def liability_split(charges: float, approved: float, settled: float, deposits: float) -> dict:
    charges, approved = round2(charges), round2(approved)
    deposits = round2(deposits)
    return {
        "chargesTotal": db.num(charges), "insurerApproved": db.num(approved),
        "insurerSettled": db.num(round2(settled)), "depositsHeld": db.num(deposits),
        "patientPayable": db.num(round2(max(0, charges - approved - deposits))),
        "aboveApproved": db.num(round2(max(0, charges - approved)))}


def discharge_readiness(has_policy: bool, pre_auths: list[dict], claims: list[dict],
                        authorizations: list[dict], above_approved: float) -> dict:
    """Makes unfinished paperwork visible; it does not block a discharge."""
    if not has_policy:
        return {"ready": True, "blockers": []}
    blockers = []
    live = _live(pre_auths)
    if not live:
        blockers.append("No pre-authorisation has been raised for this admission.")
    elif not any(d["status"] in APPROVED for d in live):
        blockers.append("No pre-authorisation has been approved yet.")
    lapsed = sum(d["status"] == "EXPIRED" for d in live)
    if lapsed:
        blockers.append(
            f"{lapsed} pre-authorisation(s) have expired and no longer cover this stay.")
    still_open = sum(d["status"] in PENDING for d in live)
    if still_open:
        blockers.append(f"{still_open} pre-authorisation(s) are still open with the insurer.")
    asked = _live(authorizations)
    if not asked:
        blockers.append("No discharge authorisation has been requested.")
    elif not any(d["status"] in APPROVED for d in asked):
        blockers.append("The discharge authorisation has not been approved yet.")
    if above_approved > 0:
        blockers.append(
            f"Charges exceed the approved amount by {db.fixed(above_approved)}, which the"
            " patient has to settle or the insurer has to enhance.")
    if not _live(claims):
        blockers.append("No cashless claim has been raised for this admission.")
    return {"ready": not blockers, "blockers": blockers}
