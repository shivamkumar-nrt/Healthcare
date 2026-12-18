"""Port of blood-bank-testing.service.ts."""

from sqlalchemy.engine import Connection, Engine

from app.core.blood_bank import core, db, http
from app.core.blood_bank.lifecycle import evaluate_unit_tests, transition_unit_status
from app.core.blood_bank.state_machine import assert_unit_transition
from app.common.filters.errors import ApiError, forbidden, not_found
from app.modules.blood_bank_testing.repository import blood_bank_testing_repository as repo
from app.modules.blood_bank_testing.entity.blood_bank_testing_entity import (
    ADVERSE_STATUSES, COMPONENT_BLOCKS_REJECTION, COMPONENT_REJECTABLE, COPIED as _COPIED,
    TESTABLE_UNIT_STATUSES, TIMES as _TIMES)

def _response(test: dict, unit: dict | None) -> dict:
    return {
        **{key: test[key] for key in _COPIED},
        **{key: db.iso(test[key]) for key in _TIMES},
        "unitNumber": unit["unitNumber"] if unit else None,
        "unitStatus": unit["status"] if unit else None,
    }


def _lifecycle(unit: dict) -> dict:
    return {"id": unit["id"], "unitNumber": unit["unitNumber"], "status": unit["status"],
            "rejectionReason": unit["rejectionReason"], "releasedAt": db.iso(unit["releasedAt"])}


def list_tests(request, tenant_id: str, query: dict):
    with request.app.state.engine.connect() as conn:
        data, meta, links = repo.page_tests(conn, request, tenant_id, query)
        units = repo.units_by_id(conn, tenant_id, list({t["unitId"] for t in data}))
        return [_response(t, units.get(t["unitId"])) for t in data], meta, links


def _reject_unit(conn: Connection, ctx: core.Ctx, unit: dict, reason: str) -> dict:
    """Rejects a unit and the stock still sitting in the bank. A component that has left
    the bank's control (reserved, issued, transferred, returned) makes the rejection fail
    rather than leave stock quietly out of sync. Returns the saved unit."""
    assert_unit_transition(unit["status"], "REJECTED")
    components = repo.locked_components_of_unit(conn, ctx.tenant_id, unit["id"])
    blocking = next((c for c in components if c["status"] in COMPONENT_BLOCKS_REJECTION), None)
    if blocking:
        raise ApiError(409, f"Component {blocking['componentNumber']} is {blocking['status']};"
                            " resolve it first before rejecting the unit")
    for component in components:
        if component["status"] in COMPONENT_REJECTABLE:
            core.move_component(conn, ctx, component, "REJECTED", event_type="REJECTED",
                                ref_type="unit", ref_id=unit["id"], reason=reason)
    return transition_unit_status(conn, ctx, unit, "REJECTED", "REJECTED", reason,
                                  patch={"rejectionReason": reason})


def record_result(engine: Engine, ctx: core.Ctx, dto: dict) -> dict:
    tenant = ctx.tenant_id
    with engine.begin() as conn:
        unit = core.lock_unit(conn, tenant, dto["unitId"])
        if unit["status"] not in TESTABLE_UNIT_STATUSES:
            raise ApiError(409, "Test results cannot be recorded for a unit that is"
                                f" {unit['status']}")
        core.require_master(conn, tenant, "TEST_TYPE", dto["testType"])

        pending = repo.find_pending(conn, tenant, unit["id"], dto["testType"])
        values = {
            "result": dto["result"],
            "resultStatus": dto["resultStatus"],
            "remarks": dto.get("remarks"),
            "labReference": dto.get("labReference"),
            "performedByUserId": ctx.user_id,
            "performedAt": db.now(),
            "verifiedByUserId": None,
            "verifiedAt": None,
        }
        if pending:
            saved = repo.update_test(conn, pending, values)
        else:
            saved = repo.insert_test(conn, {"tenantId": tenant, "unitId": unit["id"],
                                            "testType": dto["testType"], **values})

        core.record_event(conn, tenant, unit_id=unit["id"], event_type="TEST_RECORDED",
                          ref_type="test", ref_id=saved["id"],
                          data={"testType": saved["testType"],
                                "resultStatus": saved["resultStatus"]},
                          actor_user_id=ctx.user_id)
        core.audit(conn, ctx, "UPDATE" if pending else "CREATE", "blood_bank_test", saved["id"],
                   {"resultStatus": "PENDING"} if pending else None,
                   {"unitId": unit["id"], "testType": saved["testType"],
                    "resultStatus": saved["resultStatus"]})

        if saved["resultStatus"] in ADVERSE_STATUSES:
            unit = _reject_unit(conn, ctx, unit,
                                f"Test {saved['testType']} was {saved['resultStatus']}")
        else:
            if unit["status"] == "COLLECTED":
                unit = transition_unit_status(conn, ctx, unit, "TESTING", "STATUS_CHANGED")
            if unit["status"] == "TESTING":
                settings = core.get_settings(conn, tenant)
                tests = repo.tests_of_unit(conn, tenant, unit["id"])
                if evaluate_unit_tests(tests, settings["requiredUnitTestTypes"])["allRecorded"]:
                    unit = transition_unit_status(conn, ctx, unit, "QUARANTINE", "QUARANTINED")
        return _response(saved, unit)


def _lock_test(conn: Connection, tenant_id: str, test_id: str) -> dict:
    test = repo.find_test(conn, tenant_id, test_id, lock=True)
    if not test:
        raise not_found("Blood test not found")
    return test


def verify(engine: Engine, ctx: core.Ctx, test_id: str) -> dict:
    tenant = ctx.tenant_id
    with engine.begin() as conn:
        test = _lock_test(conn, tenant, test_id)
        if test["resultStatus"] in ("PENDING", "CANCELLED"):
            raise ApiError(409, f"A {test['resultStatus'].lower()} test cannot be verified")
        if test["verifiedAt"]:
            raise ApiError(409, "This test result is already verified")
        # Maker / checker: never the person who recorded the result.
        if test["performedByUserId"] == ctx.user_id:
            raise forbidden("A test result cannot be verified by the person who recorded it")
        saved = repo.update_test(conn, test,
                                 {"verifiedByUserId": ctx.user_id, "verifiedAt": db.now()})

        core.record_event(conn, tenant, unit_id=test["unitId"], event_type="TEST_VERIFIED",
                          ref_type="test", ref_id=test["id"],
                          data={"testType": test["testType"],
                                "resultStatus": test["resultStatus"]},
                          actor_user_id=ctx.user_id)
        core.audit(conn, ctx, "UPDATE", "blood_bank_test", test["id"], {"verified": False},
                   {"verified": True, "resultStatus": test["resultStatus"]})
        unit = repo.find_unit(conn, tenant, test["unitId"])
        return _response(saved, unit)


def cancel(engine: Engine, ctx: core.Ctx, test_id: str, reason: str) -> dict:
    tenant = ctx.tenant_id
    if not reason:
        raise http.bad_request("A cancellation reason is required")
    with engine.begin() as conn:
        probe = repo.find_test(conn, tenant, test_id)
        if not probe:
            raise not_found("Blood test not found")
        # Unit first, then the test row, matching record_result's lock order.
        unit = core.lock_unit(conn, tenant, probe["unitId"])
        test = _lock_test(conn, tenant, test_id)
        if test["resultStatus"] == "CANCELLED":
            raise ApiError(409, "This test is already cancelled")
        if test["verifiedAt"]:
            raise ApiError(409, "A verified test result cannot be cancelled")
        if unit["status"] not in TESTABLE_UNIT_STATUSES:
            raise ApiError(409, f"Tests of a unit that is {unit['status']} cannot be cancelled")
        previous = test["resultStatus"]
        saved = repo.update_test(conn, test, {
            "resultStatus": "CANCELLED",
            "remarks": "\n".join(filter(None, (test["remarks"], f"Cancelled: {reason}"))),
        })
        core.audit(conn, ctx, "STATUS_CHANGE", "blood_bank_test", test["id"],
                   {"resultStatus": previous}, {"resultStatus": "CANCELLED", "reason": reason})

        # A cancelled result can no longer support "all tests in".
        if unit["status"] == "QUARANTINE":
            settings = core.get_settings(conn, tenant)
            tests = repo.tests_of_unit(conn, tenant, unit["id"])
            if not evaluate_unit_tests(tests, settings["requiredUnitTestTypes"])["allRecorded"]:
                unit = transition_unit_status(conn, ctx, unit, "TESTING", "STATUS_CHANGED",
                                              "A recorded test was cancelled")
        return _response(saved, unit)


def release_unit(engine: Engine, ctx: core.Ctx, unit_id: str) -> dict:
    tenant = ctx.tenant_id
    with engine.begin() as conn:
        unit = core.lock_unit(conn, tenant, unit_id)
        required = core.get_settings(conn, tenant)["requiredUnitTestTypes"]
        if not required:
            raise ApiError(409, "Mandatory unit tests are not configured")
        evaluation = evaluate_unit_tests(
            repo.tests_of_unit(conn, tenant, unit["id"]), required)
        if evaluation["hasAdverseResult"] or unit["status"] == "REJECTED":
            raise ApiError(409, "A unit with a reactive or rejected test cannot be released")
        if unit["status"] != "QUARANTINE":
            raise ApiError(409, "Only a unit in QUARANTINE can be released; this unit is"
                                f" {unit['status']}")
        if not evaluation["allVerified"]:
            raise ApiError(409, "Tests not yet acceptable and verified: "
                                f"{', '.join(evaluation['missingOrUnverified'])}")
        saved = transition_unit_status(
            conn, ctx, unit, "RELEASED", "RELEASED",
            patch={"releasedAt": db.now(), "releasedByUserId": ctx.user_id})
        return _lifecycle(saved)


def reject_unit_manually(engine: Engine, ctx: core.Ctx, unit_id: str, reason: str) -> dict:
    if not reason:
        raise http.bad_request("A rejection reason is required")
    with engine.begin() as conn:
        unit = core.lock_unit(conn, ctx.tenant_id, unit_id)
        return _lifecycle(_reject_unit(conn, ctx, unit, reason))
