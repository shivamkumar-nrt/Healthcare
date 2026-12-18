"""Port of blood-bank-unit-lifecycle.ts."""

from sqlalchemy.engine import Connection

from app.core.blood_bank import core, db
from app.core.blood_bank.state_machine import assert_unit_transition


def transition_unit_status(conn: Connection, ctx: core.Ctx, unit: dict, to: str, event_type: str,
                           reason: str | None = None, patch: dict | None = None) -> dict:
    """The one place a unit's status changes in testing and processing. `unit` must have
    been read with `core.lock_unit`; `patch` is written in the same update. Returns the saved
    row."""
    source = unit["status"]
    assert_unit_transition(source, to)
    saved = db.update(conn, "blood_bank_units", unit,
                      {"status": to, **(patch or {}), "updatedByUserId": ctx.user_id})
    core.record_event(conn, ctx.tenant_id, unit_id=unit["id"], event_type=event_type,
                      actor_user_id=ctx.user_id, from_status=source, to_status=to,
                      data={"reason": reason} if reason else {})
    core.audit(conn, ctx, "STATUS_CHANGE", "blood_bank_unit", unit["id"], {"status": source},
               {"status": to, "reason": reason})
    return saved


def evaluate_unit_tests(tests: list[dict], required_types: list[str]) -> dict:
    """An empty mandatory panel never counts as complete."""
    live = [t for t in tests if t["resultStatus"] != "CANCELLED"]

    def acceptable(test_type):
        return [t for t in live
                if t["testType"] == test_type and t["resultStatus"] == "ACCEPTABLE"]

    unverified = [name for name in required_types
                  if not any(t["verifiedAt"] is not None for t in acceptable(name))]
    return {
        "hasAdverseResult": any(t["resultStatus"] in ("REACTIVE", "REJECTED") for t in live),
        "allRecorded": bool(required_types) and all(acceptable(n) for n in required_types),
        "allVerified": bool(required_types) and not unverified,
        "missingOrUnverified": unverified,
    }
