"""Donor eligibility: port of blood-bank.eligibility.ts (pure decision) and
blood-bank-eligibility.service.ts (loads what the decision needs). Donors,
assessments and collections all go through here, so one rule gives one decision.

Dates are 'YYYY-MM-DD' strings handled in UTC.
"""

from calendar import monthrange
from datetime import date, datetime, timedelta

from sqlalchemy.engine import Connection

from app.core.blood_bank import core, db
from app.core.blood_bank.utils import is_valid_date_only, today_utc
from app.common.filters.errors import not_found


def _parse(value: str) -> date:
    if not is_valid_date_only(value):
        raise ValueError(f'Invalid date "{value}", expected YYYY-MM-DD')
    return date.fromisoformat(value)


def add_interval(day: str, value: int, unit: str) -> str:
    """Calendar-aware: 31 January + 1 month is the last day of February."""
    if not isinstance(value, int) or value <= 0:
        raise ValueError("Interval value must be a positive integer")
    start = _parse(day)
    if unit in ("DAYS", "WEEKS"):
        return (start + timedelta(days=value * (7 if unit == "WEEKS" else 1))).isoformat()
    months = start.month - 1 + value
    year, month = start.year + months // 12, months % 12 + 1
    return date(year, month, min(start.day, monthrange(year, month)[1])).isoformat()


def days_between(start: str, end: str) -> int:
    return (_parse(end) - _parse(start)).days


def compute_next_eligible_date(last_donation: str, rule: dict) -> str:
    return add_interval(last_donation, rule["intervalValue"], rule["intervalUnit"])


def select_donation_rule(rules: list[dict], *, bank_id: str, donation_type: str | None,
                         on_date: str) -> dict | None:
    """Active and in effect; bank-specific beats tenant-wide, a named donation type beats
    "every type", then the most recently effective."""
    applicable = [
        r for r in rules
        if r["isActive"] and r["effectiveFrom"] <= on_date
        and (r["effectiveTo"] is None or on_date <= r["effectiveTo"])
        and (r["bloodBankId"] is None or r["bloodBankId"] == bank_id)
        and (r["donationType"] is None or r["donationType"] == donation_type)
    ]
    applicable.sort(key=lambda r: r["effectiveFrom"], reverse=True)
    applicable.sort(key=lambda r: (r["bloodBankId"] is not None, r["donationType"] is not None),
                    reverse=True)
    return applicable[0] if applicable else None


def evaluate_eligibility(*, stage: str, today: str, now: datetime, donor: dict,
                         rule: dict | None, screenings: list[dict], required_types: list[str],
                         assessment: dict | None, validity_hours: float | None) -> dict:
    """`stage` is ASSESSMENT or COLLECTION. `screenings` hold testType, resultStatus,
    verified; `assessment` holds status, assessedAt, consumedByCollectionId."""
    checks: list[dict] = []

    def add(code, passed, message):
        checks.append({"code": code, "passed": passed, "message": message})

    active = donor["status"] == "ACTIVE"
    add("DONOR_ACTIVE", active, "Donor is active." if active else "Donor is inactive.")

    permanent = donor["eligibilityStatus"] == "PERMANENTLY_DEFERRED"
    add("PERMANENT_DEFERRAL", not permanent,
        "Donor is permanently deferred." if permanent else "No permanent deferral on record.")

    # A temporary deferral lapses by date; the stored status alone is not trusted.
    until = donor["deferredUntil"]
    deferred = donor["eligibilityStatus"] == "TEMPORARILY_DEFERRED" and (
        until is None or until > today)
    add("TEMPORARY_DEFERRAL", not deferred,
        "No active temporary deferral." if not deferred else
        f"Donor is temporarily deferred until {until}." if until else
        "Donor is temporarily deferred.")

    last = donor["lastDonationDate"]
    next_date = remaining = None
    if last is None:
        add("DONATION_INTERVAL", True, "No previous donation on record.")
    elif rule is None:
        add("DONATION_INTERVAL", False,
            "A previous donation exists but no donation interval rule is configured.")
    else:
        next_date = compute_next_eligible_date(last, rule)
        remaining = max(0, days_between(today, next_date))
        passed = today >= next_date
        add("DONATION_INTERVAL", passed,
            f"Minimum interval satisfied (eligible since {next_date})." if passed else
            f"Donor is currently not eligible for donation. Next eligible date is {next_date}"
            f" ({remaining} day(s) remaining).")

    live = [s for s in screenings if s["resultStatus"] != "CANCELLED"]
    missing = [t for t in required_types if not any(s["testType"] == t for s in live)]
    pending = [s for s in live if s["resultStatus"] == "PENDING" or not s["verified"]]
    complete = not missing and not pending and bool(live)
    add("SCREENING_COMPLETE", complete,
        "Required screening is complete and verified." if complete else
        f"Screening not done for: {', '.join(missing)}." if missing else
        "No screening has been recorded." if not live else
        "Screening results are pending or unverified.")

    bad = [s for s in live if s["resultStatus"] in ("REACTIVE", "REJECTED")]
    add("SCREENING_ACCEPTABLE", not bad,
        "No reactive or rejected screening results." if not bad else
        f"Unacceptable screening result for: {', '.join(s['testType'] for s in bad)}.")

    if stage == "COLLECTION":
        a = assessment
        add("ASSESSMENT_PRESENT", a is not None,
            "Eligibility assessment found." if a else "No eligibility assessment found.")
        eligible = bool(a) and a["status"] == "ELIGIBLE"
        add("ASSESSMENT_ELIGIBLE", eligible,
            "Final eligibility decision is Eligible." if eligible else
            f"Final eligibility decision is {a['status'] if a else 'missing'}.")
        unused = bool(a) and a["consumedByCollectionId"] is None
        add("ASSESSMENT_UNUSED", unused,
            "Assessment has not been used for a collection." if unused else
            "Assessment was already used for a collection.")
        fresh = bool(a) and (validity_hours is None or
                             now - a["assessedAt"] <= timedelta(hours=validity_hours))
        add("ASSESSMENT_FRESH", fresh,
            "Assessment is within its validity window." if fresh else
            "Assessment has expired; reassess the donor.")

    blocking = [c["code"] for c in checks if not c["passed"]]
    return {
        "allowed": not blocking,
        "checks": checks,
        "blockingCodes": blocking,
        "lastDonationDate": last,
        "nextEligibleDate": next_date,
        "remainingDays": remaining,
        "ruleId": rule["id"] if rule else None,
        "ruleIntervalValue": rule["intervalValue"] if rule else None,
        "ruleIntervalUnit": rule["intervalUnit"] if rule else None,
    }


# --- blood-bank-eligibility.service.ts --------------------------------------

def load_donation_rules(conn: Connection, tenant_id: str) -> list[dict]:
    return db.find(conn, "blood_bank_donation_rules", tenant_id, isActive=True)


def load_live_screenings(conn: Connection, tenant_id: str, donor_id: str,
                         screening_ids: list[str] | None = None) -> list[dict]:
    """Screenings that still count: the given ids, or the newest per test type."""
    table = "blood_bank_donor_screenings"
    if screening_ids:
        return db.find(conn, table, tenant_id, donorId=donor_id, id=screening_ids)
    found = db.rows(
        conn, f'SELECT * FROM {table} WHERE "tenantId" = :tenant AND "donorId" = :donor'
              ' AND "deletedAt" IS NULL AND "resultStatus" <> \'CANCELLED\''
              ' ORDER BY "screenedAt" DESC, "createdAt" DESC', tenant=tenant_id, donor=donor_id)
    latest: dict = {}
    for screening in found:
        latest.setdefault(screening["testType"], screening)
    return list(latest.values())


def _evaluate(stage, donor, rule, screenings, settings, today, now, assessment) -> dict:
    return evaluate_eligibility(
        stage=stage, today=today, now=now, donor=donor, rule=rule,
        screenings=[{"testType": s["testType"], "resultStatus": s["resultStatus"],
                     "verified": s["verifiedAt"] is not None} for s in screenings],
        required_types=settings["requiredScreeningTestTypes"], assessment=assessment,
        validity_hours=settings["assessmentValidityHours"])


def evaluate_for_collection(conn: Connection, tenant_id: str, *, donor_id: str, bank_id: str,
                            donation_type: str | None, assessment_id: str,
                            allow_consumed_by: str | None = None,
                            lock_donor: bool = False) -> dict:
    """{result, donor, assessment, rule}. `allow_consumed_by` is a collection re-checking
    its own assessment, which then counts as unused."""
    donor = db.find_one(conn, "blood_bank_donors", tenant_id, lock=lock_donor, id=donor_id)
    if not donor:
        raise not_found("Donor not found")
    # Scoped by donor: another donor's assessment must never authorise this collection.
    assessment = db.find_one(conn, "blood_bank_donor_assessments", tenant_id, id=assessment_id,
                             donorId=donor["id"])
    now = db.now()
    today = today_utc(now)
    rule = select_donation_rule(load_donation_rules(conn, tenant_id), bank_id=bank_id,
                                donation_type=donation_type, on_date=today)
    given = None
    if assessment:
        own = allow_consumed_by is not None and \
            assessment["consumedByCollectionId"] == allow_consumed_by
        given = {"status": assessment["status"], "assessedAt": assessment["assessedAt"],
                 "consumedByCollectionId": None if own else assessment["consumedByCollectionId"]}
    result = _evaluate("COLLECTION", donor, rule,
                       load_live_screenings(conn, tenant_id, donor["id"]),
                       core.get_settings(conn, tenant_id), today, now, given)
    return {"result": result, "donor": donor, "assessment": assessment, "rule": rule}


def evaluate_for_assessment(conn: Connection, tenant_id: str, donor: dict, *, bank_id: str,
                            donation_type: str | None,
                            screening_ids: list[str] | None = None) -> dict:
    """Could `donor` be declared ELIGIBLE now? {result, rule, screenings, settings}."""
    now = db.now()
    today = today_utc(now)
    settings = core.get_settings(conn, tenant_id)
    screenings = load_live_screenings(conn, tenant_id, donor["id"], screening_ids)
    rule = select_donation_rule(load_donation_rules(conn, tenant_id), bank_id=bank_id,
                                donation_type=donation_type, on_date=today)
    result = _evaluate("ASSESSMENT", donor, rule, screenings, settings, today, now, None)
    return {"result": result, "rule": rule, "screenings": screenings, "settings": settings}


def apply_completed_donation(conn: Connection, ctx: core.Ctx, donor: dict,
                             collected_at: datetime, rule: dict | None) -> dict:
    """Moves the donor's history on; `donor` must be locked. Returns the saved row."""
    keys = ("lastDonationDate", "nextEligibleDate", "totalDonations", "eligibilityStatus")
    before = {k: donor[k] for k in keys}
    # A back-dated collection must not move the last donation backwards.
    collected_on = today_utc(collected_at)
    last = donor["lastDonationDate"] \
        if donor["lastDonationDate"] and donor["lastDonationDate"] > collected_on \
        else collected_on
    saved = db.update(conn, "blood_bank_donors", donor, {
        "lastDonationDate": last,
        "nextEligibleDate": compute_next_eligible_date(last, rule) if rule else None,
        "totalDonations": donor["totalDonations"] + 1,
        # The next donation needs a fresh assessment; the old decision is spent.
        "eligibilityStatus": "PENDING_REVIEW",
        "deferredUntil": None,
        "deferralReason": None,
        "updatedByUserId": ctx.user_id,
    })
    core.audit(conn, ctx, "UPDATE", "blood_bank_donor", donor["id"], before,
               {k: saved[k] for k in keys})
    return saved
