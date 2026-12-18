"""Live bell push and webhook from notify_staff, and the setup-guide wake-up. Setup: see
test_tax_rates.py."""

import asyncio
import json
import threading

from app.core import dispatch, setup_guide_live, staff_notice, staff_notify
from app.modules.departments.service import departments_service as departments
from app.modules.appointments.service import appointments_referral_writes_service as referral_writes
from tests.harness import director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401


def test_notify_staff_pushes_live_and_queues_webhook(app, monkeypatch):  # noqa: F811
    engine = app.state.engine
    clinic = director_clinic(engine, "departments", ("read",))
    pushed, hooks = [], []
    monkeypatch.setattr(staff_notice, "listeners", [lambda *a, **k: pushed.append(a)])
    monkeypatch.setattr(dispatch, "enqueue_webhook",
                        lambda eng, settings, tenant, event, **kw: hooks.append((tenant, event)))
    from sqlalchemy import text
    with engine.begin() as conn:
        conn.execute(text(
            'INSERT INTO notification_settings ("tenantId", "channelEnabled", "eventMatrix")'
            " VALUES (:t, CAST(:c AS jsonb), CAST(:m AS jsonb))"),
            {"t": clinic["tenant"], "c": json.dumps({"in_app": True, "webhook": True}),
             "m": json.dumps({"staff_account_changed": {"in_app": True, "webhook": True}})})
    staff_notify.notify_staff(
        engine, clinic["tenant"], "staff_account_changed", title="t", message="m",
        entity_type="staff_account", entity_id=clinic["users"]["director"], directors=True)
    assert pushed == [(clinic["tenant"], [clinic["users"]["director"]], "created")]
    assert hooks == [(clinic["tenant"], "staff_account_changed")]


def test_in_app_off_sends_no_push(app, monkeypatch):  # noqa: F811
    engine = app.state.engine
    clinic = director_clinic(engine, "departments", ("read",))
    pushed = []
    monkeypatch.setattr(staff_notice, "listeners", [lambda *a, **k: pushed.append(a)])
    from sqlalchemy import text
    with engine.begin() as conn:
        conn.execute(text(
            'INSERT INTO notification_settings ("tenantId", "channelEnabled")'
            " VALUES (:t, CAST(:c AS jsonb))"), {"t": clinic["tenant"], "c": json.dumps({})})
    staff_notify.notify_staff(
        engine, clinic["tenant"], "staff_account_changed", title="t", message="m",
        entity_type="staff_account", entity_id="x", directors=True)
    assert pushed == []


def test_publish_for_tenant_wakes_open_streams():
    async def watch():
        entry = setup_guide_live.subscribe("tenant-1")
        other = setup_guide_live.subscribe("tenant-2")
        threading.Thread(target=setup_guide_live.publish_for_tenant, args=("tenant-1",)).start()
        await asyncio.wait_for(entry[1].wait(), 2)
        woke_other = other[1].is_set()
        setup_guide_live.unsubscribe("tenant-1", entry)
        setup_guide_live.unsubscribe("tenant-2", other)
        return woke_other

    assert asyncio.run(watch()) is False
    setup_guide_live.publish_for_tenant("nobody")  # no stream open: nothing to do


def test_department_writes_publish_for_the_tenant(app, monkeypatch):  # noqa: F811
    engine = app.state.engine
    clinic = director_clinic(engine, "departments", ("read",))
    seen = []
    monkeypatch.setattr(departments, "publish_for_tenant", seen.append)
    made = departments.create_department(
        engine, clinic["tenant"], {"name": "Skin", "type": "Clinical"})
    departments.update_department(engine, clinic["tenant"], made["id"], {"floor": "2"})
    departments.delete_department(engine, clinic["tenant"], made["id"])
    assert seen == [clinic["tenant"]] * 3


def test_referral_helpers():
    assert referral_writes.patient_first_name("Dr. Asha Kumar") == "Asha"
    assert referral_writes.patient_first_name("  ") == "your patient"


def test_referral_message_reaches_the_patient(app):  # noqa: F811
    from sqlalchemy import text
    from app.common.guards.auth import User
    engine = app.state.engine
    clinic = director_clinic(engine, "departments", ("read",))
    with engine.begin() as conn:
        patient = str(conn.execute(text(
            'INSERT INTO patients ("fullName") VALUES (\'Asha Kumar\') RETURNING id')).scalar_one())
    user = type("U", (), {"tenant_id": clinic["tenant"], "id": clinic["users"]["director"]})()
    referral = {"id": "11111111-1111-1111-1111-111111111111", "patientId": patient,
                "referralType": "External-Out", "sourceDoctorId": clinic["users"]["director"],
                "targetDoctorId": None, "targetDoctorName": "Dr Rao",
                "targetHospitalName": "City", "referralNumber": "REF-1", "urgency": "Urgent"}
    referral_writes._tell_patient(engine, user, referral)
    with engine.connect() as conn:
        row = conn.execute(text(
            'SELECT title, message, type FROM patient_notifications WHERE "patientId" = :p'),
            {"p": patient}).one()
    assert row.title == "You have an urgent referral" and row.type == "warning"
    assert "Dr Rao (City) (REF-1)" in row.message
    referral_writes._tell_patient(engine, user, {**referral, "referralType": "External-In"})
    with engine.connect() as conn:
        assert conn.execute(text('SELECT count(*) FROM patient_notifications WHERE "patientId"'
                                 " = :p"), {"p": patient}).scalar() == 1


def test_released_booking_tells_the_patient_through_the_clinic_template(monkeypatch):
    from app.modules.patient_portal_booking.service import patient_portal_booking_notices_service as portal
    from app.modules.patient_portal_payments.service import patient_portal_payments_sweeps_service as sweeps
    facts = {"patient": "p", "tenant": "t", "branch": None, "doctor": None, "day": "2026-12-20",
             "start": "10:30", "visitType": "Consultation", "email": "a@example.test",
             "phone": "+910000000000", "name": "Asha", "clinic": "Twacha", "doctorName": "Dr Rao",
             "doctorEmail": None}
    sent, noted = [], []
    monkeypatch.setattr(portal, "_facts", lambda engine, appointment: facts)
    monkeypatch.setattr(portal, "_in_app", lambda *a: noted.append(a))
    monkeypatch.setattr(portal, "_update_mail", lambda *a: noted.append(("mail", a[2])))
    monkeypatch.setattr(portal.sending, "send_for_event",
                        lambda engine, tenant, event, title, message, **kw: sent.append(
                            (event, title, message, kw["values"]["appointmentStatus"])))
    sweeps_tell = sweeps._tell
    monkeypatch.setattr("app.modules.appointments.service.appointments_notices_service.released", lambda *a: None)
    sweeps_tell(None, "t", "appt-1")
    assert sent == [("appointment_cancelled", "Twacha appointment cancelled",
                     "Your appointment with Dr Rao on 2026-12-20 at 10:30 is now Cancelled.",
                     "Cancelled")]
    assert ("mail", "Cancelled") in noted


def test_broadcast_excludes_doctors_keeps_named_doctor(app):  # noqa: F811
    from sqlalchemy import text
    engine = app.state.engine
    clinic = director_clinic(engine, "departments", ("read",))
    director = clinic["users"]["director"]
    kind = "x_excl_" + str(clinic["tenant"])[:8]
    with engine.begin() as conn:
        role = conn.execute(text('SELECT "roleId" FROM users WHERE id = :u'),
                            {"u": director}).scalar()
        conn.execute(text("UPDATE roles SET name = 'Senior Doctor' WHERE id = :r"), {"r": role})
    with engine.connect() as conn:
        assert staff_notify.exclude_doctor_ids(conn, clinic["tenant"], [str(director)]) == []
        assert staff_notify.exclude_doctor_ids(conn, clinic["tenant"], []) == []
    staff_notify.notify_staff(
        engine, clinic["tenant"], "staff_account_changed", title="t", message="m",
        entity_type=kind, entity_id="e1", directors=True,
        broadcast_excludes_doctors=True)
    staff_notify.notify_staff(
        engine, clinic["tenant"], "staff_account_changed", title="t", message="m",
        entity_type=kind, entity_id="e2", user_ids=[director], directors=True,
        broadcast_excludes_doctors=True)
    with engine.connect() as conn:
        rows = dict(conn.execute(text(
            'SELECT "entityId", count(*) FROM notifications WHERE "entityType" = :k'
            ' GROUP BY 1'), {"k": kind}).all())
    assert "e1" not in rows and rows["e2"] == 1
