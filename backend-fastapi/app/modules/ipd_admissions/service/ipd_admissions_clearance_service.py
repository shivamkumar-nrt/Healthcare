"""The two discharge steps an admission needs: assertCanDischarge and closeOut."""

from datetime import datetime
from decimal import Decimal

from sqlalchemy.engine import Connection

from app.modules.ipd_admissions.repository import ipd_admissions_clearance_repository as repo
from app.modules.ipd_beds.service import ipd_beds_common_service as common
from app.modules.ipd_beds.service.ipd_beds_common_service import conflict



def money(value: float) -> str:
    """`₹${value.toLocaleString('en-IN', {maximumFractionDigits: 2})}`."""
    amount = Decimal(repr(float(value))).quantize(Decimal("0.01"), rounding="ROUND_HALF_UP")
    sign, (whole, _, fraction) = "-" if amount < 0 else "", f"{abs(amount):.2f}".partition(".")
    head, tail = whole[:-3], whole[-3:]
    groups = []
    while head:
        groups.insert(0, head[-2:])
        head = head[:-2]
    fraction = fraction.rstrip("0")
    return f"₹{sign}{','.join([*groups, tail])}{f'.{fraction}' if fraction else ''}"


def _plural(n: int, one: str, many: str | None = None) -> str:
    return f"{n} {one if n == 1 else many or one + 's'}"


def _facts(conn: Connection, tenant_id: str, admission_id: str) -> dict:
    raw = repo.discharge_facts(conn, tenant_id, admission_id, common.now().replace(microsecond=0))
    return {
        **{k: raw[k] for k in ("summary", "doses", "lab", "alerts", "plans", "unbilled",
                               "theatre", "booked", "recovery")},
        "billsDue": max(0.0, raw["billed"] - raw["paidByPatient"]),
        "corporateDue": max(0.0, raw["corporateBilled"] - raw["paidByCorporate"]),
        "deposit": raw["deposited"] - raw["paidByDeposit"],
    }


def evaluate(facts: dict, outcome: str) -> list[dict]:
    """evaluateClearances()."""
    signed = facts["summary"] == "Signed"
    summary_blocks = not signed and outcome not in ("LAMA", "Expired")

    def item(key, label, status, blocking, detail):
        return {"key": key, "label": label, "status": status, "blocking": blocking,
                "detail": detail}

    doses, lab, alerts, plans = (facts[k] for k in ("doses", "lab", "alerts", "plans"))
    corporate = (f" {money(facts['corporateDue'])} is owed by the sponsoring company on credit."
                 if facts["corporateDue"] > 0 else "")
    items = [
        item("summary", "Discharge summary",
             "clear" if signed else "blocked" if summary_blocks else "info", summary_blocks,
             "Signed by a doctor." if signed else "A draft exists but is not signed yet."
             if facts["summary"] == "Draft" else "Not written yet."),
        item("doses", "Medicines due", "blocked" if doses else "clear", bool(doses),
             f"{_plural(doses, 'dose')} past due and not charted." if doses
             else "Every due dose is charted."),
        item("lab", "Laboratory", "blocked" if lab else "clear", bool(lab),
             f"{_plural(lab, 'lab order')} still with the lab." if lab
             else "No lab work outstanding."),
        item("alerts", "Urgent nursing notes", "info" if alerts else "clear", False,
             f"{_plural(alerts, 'urgent note')} not acknowledged." if alerts
             else "All acknowledged."),
        item("careplans", "Nursing care plans", "info" if plans else "clear", False,
             f"{_plural(plans, 'care plan item')} still active. They are closed when the patient"
             " leaves." if plans else "None active."),
        item("billing", "Billing", "info", False,
             f"{money(facts['unbilled'])} not yet billed, {money(facts['billsDue'])} due on issued"
             f" bills, {money(facts['deposit'])} held as deposit.{corporate}"
             " The final bill is issued after discharge."),
    ]
    theatre, booked, recovery = facts["theatre"], facts["booked"], facts["recovery"]
    if theatre or booked or recovery:
        blocked = bool(theatre or recovery)
        parts = [
            f"{_plural(theatre, 'surgery')} still in theatre." if theatre else None,
            "The patient is still in the recovery room. Discharge them from recovery first."
            if recovery else None,
            f"{_plural(booked, 'booked surgery')} will be cancelled at discharge."
            if booked else None,
        ]
        items.append(item("surgery", "Surgery", "blocked" if blocked else "info", blocked,
                          " ".join(p for p in parts if p)))
    return items


def assert_can_discharge(conn: Connection, admission: dict, outcome: str,
                         override_reason: str | None) -> str | None:
    items = evaluate(_facts(conn, admission["tenantId"], admission["id"]), outcome)
    blocking = [i for i in items if i["blocking"]]
    if not blocking:
        return None
    reason = (override_reason or "").strip()
    if len(reason) >= 10:
        return reason
    raise conflict("The patient cannot be discharged yet: "
                   + " ".join(f"{i['label']}: {i['detail']}" for i in blocking))


def close_out(conn: Connection, admission: dict, user_id: str, at: datetime) -> dict:
    """What is still running when an admission ends is stopped, in the discharge transaction."""
    admission_id = admission["id"]
    orders = repo.open_orders(conn, admission["tenantId"], admission_id)
    stoppable = [o for o in orders if o["orderType"] != "Lab"]
    for order in stoppable:
        repo.update_order(conn, order, {
            "status": "Stopped", "stopAt": at if at > order["startAt"] else None,
            "statusHistory": [*order["statusHistory"], {
                "status": "Stopped", "at": common.iso(at), "byUserId": user_id,
                "reason": "Patient left the hospital"}]})
    if stoppable:
        repo.cancel_pending_doses(conn, [o["id"] for o in stoppable])
    when = at.replace(microsecond=0)
    params = {"a": admission_id, "u": user_id, "at": when}
    visits = repo.end_doctor_visits(conn, params)
    plans = repo.resolve_care_plans(conn, params)
    # Booked surgery, open consults, the diet and isolation all end with the stay.
    repo.cancel_booked_surgery(conn, params)
    repo.withdraw_consults(conn, params)
    repo.stop_diet_orders(conn, params)
    repo.end_isolation(conn, params)
    return {"ordersStopped": len(stoppable), "visitsEnded": visits, "carePlansClosed": plans}
