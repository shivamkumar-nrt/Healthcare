"""The shared blood bank layer: the pure rules, and the row helpers on the database."""

from datetime import datetime, timedelta

import pytest

from app.core.blood_bank import (
    codes, core, db, eligibility, flow, lifecycle, notify, state_machine, utils)
from tests import blood_bank_support as bb
from tests.test_tax_rates import app, pytestmark  # noqa: F401


def test_transitions():
    state_machine.assert_component_transition("AVAILABLE", "RESERVED")
    with pytest.raises(state_machine.InvalidTransitionError) as refused:
        state_machine.assert_component_transition("DISPOSED", "AVAILABLE")
    assert refused.value.status == 409
    assert refused.value.message == "Blood component cannot move from DISPOSED to AVAILABLE"


def test_eligibility_rules():
    assert eligibility.add_interval("2026-01-31", 1, "MONTHS") == "2026-02-28"
    assert eligibility.add_interval("2026-11-30", 3, "MONTHS") == "2027-02-28"
    assert eligibility.add_interval("2026-01-01", 2, "WEEKS") == "2026-01-15"
    rule = {"isActive": True, "effectiveTo": None, "bloodBankId": None, "donationType": None}
    rules = [{**rule, "id": "old", "effectiveFrom": "2025-01-01"},
             {**rule, "id": "new", "effectiveFrom": "2026-01-01"},
             {**rule, "id": "bank", "effectiveFrom": "2024-01-01", "bloodBankId": "b"}]
    pick = lambda bank: eligibility.select_donation_rule(
        rules, bank_id=bank, donation_type=None, on_date="2026-06-01")["id"]
    assert (pick("b"), pick("other")) == ("bank", "new")


def test_unit_tests_evaluation():
    done = {"testType": "HIV", "resultStatus": "ACCEPTABLE", "verifiedAt": None}
    assert lifecycle.evaluate_unit_tests([done], ["HIV"])["allRecorded"]
    assert not lifecycle.evaluate_unit_tests([done], ["HIV"])["allVerified"]
    assert not lifecycle.evaluate_unit_tests([done], [])["allRecorded"]


def test_dates():
    low, high = utils.to_timestamp_range("2026-01-01", "2026-01-01")
    assert high - low == timedelta(days=1)
    assert utils.is_valid_date_only("2026-02-28") and not utils.is_valid_date_only("2026-02-30")


def test_rows_and_lifecycle(app):  # noqa: F811
    engine = app.state.engine
    clinic = bb.seed(engine)
    tenant, user = clinic["tenant"], clinic["users"]["director"]
    ctx = core.Ctx(user, tenant)
    patient = bb.patient(engine, clinic)
    moment = datetime.fromisoformat("2026-03-01T10:30:00+00:00")
    with engine.begin() as conn:
        assert codes.next_number(conn, tenant, "UNIT", "BB", now=moment) == "BB-2026-000001"
        assert codes.next_number(conn, tenant, "UNIT", "BB", now=moment) == "BB-2026-000002"
        bank = db.insert(conn, "blood_banks", {"tenantId": tenant, "code": "B1", "name": "B"})
        core.assert_blood_bank(conn, tenant, bank["id"], require_active=True)
        assert core.assert_patient_in_tenant(conn, tenant, patient)["id"] == patient
        flow.assert_active_tenant_user(conn, tenant, user, "Collector")
        donor = db.insert(conn, "blood_bank_donors", {
            "tenantId": tenant, "donorNumber": "D1", "fullName": "D",
            "dateOfBirth": "1990-01-01", "gender": "MALE", "bloodGroup": "O+"})
        assert donor["dateOfBirth"] == "1990-01-01"
        assessment = db.insert(conn, "blood_bank_donor_assessments", {
            "tenantId": tenant, "donorId": donor["id"], "bloodBankId": bank["id"],
            "assessedByUserId": user, "status": "ELIGIBLE", "screeningIds": []})
        outcome = eligibility.evaluate_for_collection(
            conn, tenant, donor_id=donor["id"], bank_id=bank["id"], donation_type=None,
            assessment_id=assessment["id"], lock_donor=True)
        assert outcome["result"]["blockingCodes"] == ["SCREENING_COMPLETE"]
        donated = eligibility.apply_completed_donation(conn, ctx, donor, moment, None)
        assert donated["totalDonations"] == 1 and donated["lastDonationDate"] == "2026-03-01"
        collection = db.insert(conn, "blood_bank_collections", {
            "tenantId": tenant, "collectionNumber": "C1", "donorId": donor["id"],
            "bloodBankId": bank["id"], "assessmentId": assessment["id"],
            "collectedAt": moment, "bloodGroup": "O+", "collectorUserId": user})
        assert collection["collectedAt"] == moment
        assert db.iso(collection["collectedAt"]) == "2026-03-01T10:30:00.000Z"
        unit = db.insert(conn, "blood_bank_units", {
            "tenantId": tenant, "unitNumber": "U1", "qrToken": core.new_qr_token(),
            "collectionId": collection["id"], "donorId": donor["id"], "bloodBankId": bank["id"],
            "bloodGroup": "O+", "collectedAt": moment})
        component = db.insert(conn, "blood_bank_components", {
            "tenantId": tenant, "componentNumber": "X1", "qrToken": core.new_qr_token(),
            "unitId": unit["id"], "componentCode": "PRBC", "bloodBankId": bank["id"],
            "bloodGroup": "O+", "collectedAt": moment, "processedAt": moment,
            "expiresAt": db.now() + timedelta(days=10)})

    with engine.begin() as conn:
        locked = core.lock_unit(conn, tenant, unit["id"])
        released = lifecycle.transition_unit_status(
            conn, ctx, lifecycle.transition_unit_status(
                conn, ctx, locked, "QUARANTINE", "QUARANTINED"), "RELEASED", "RELEASED")
        assert released["version"] == 3 and released["updatedAt"] >= released["createdAt"]
        flow.assert_unit_allocatable(conn, tenant, unit["id"])
        held = core.lock_component(conn, tenant, component["id"])
        flow.assert_component_not_expired(held, db.now())
        moved = core.move_component(conn, ctx, held, "AVAILABLE", event_type="RELEASED")
        assert (moved["status"], moved["version"]) == ("AVAILABLE", 2)
        assert db.update(conn, "blood_bank_components", moved, {"status": "AVAILABLE"}) is moved
        assert db.count(conn, "blood_bank_components", tenant, status=("AVAILABLE", "ISSUED")) == 1
        assert core.has_permission(conn, user, "TENANT", tenant, "tenant:blood_bank.qr:read")

    with pytest.raises(Exception) as clash:
        with engine.begin() as conn, db.unique_conflict("taken"):
            db.insert(conn, "blood_banks", {"tenantId": tenant, "code": "B1", "name": "again"})
    assert clash.value.status == 409
    events = bb.rows(engine, 'SELECT "eventType" FROM blood_bank_unit_events WHERE "tenantId" = :t',
                     t=tenant)
    assert len(events) == 3

    notice = dict(event_id="blood_bank_expired", title="Expired", message="1 component expired",
                  permission_slugs=["tenant:blood_bank.expiry:read"], entity_type="bb_test",
                  entity_id=bank["id"], action_url="/blood-bank/expiry")
    assert notify.create_blood_bank_alert_notifications(engine, tenant, **notice) == 2
    assert notify.create_blood_bank_alert_notifications(engine, tenant, **notice) == 2
    assert bb.rows(engine, 'SELECT count(*) FROM notifications WHERE "tenantId" = :t',
                   t=tenant) == [[2]]
