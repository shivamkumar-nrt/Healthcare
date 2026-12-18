"""Each scheduled job run once against a throwaway clinic, the lifespan, and the infra
middleware. Setup: see test_tax_rates.py."""

import threading
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core import jobs, schedule, sessions
from app.modules.communication.service import communication_reminders_service as reminders
from app.modules.ipd_clinical.service import ipd_clinical_retention_service as retention
from app.modules.patient_portal_payments.service import patient_portal_payments_sweeps_service as sweeps
from app.modules.pharmacy_automation.service import pharmacy_automation_scheduler_service as pharmacy
from tests import scenario
from tests.test_tax_rates import app, pytestmark  # noqa: F401


@pytest.fixture(scope="module")
def engine(app):  # noqa: F811
    return app.state.engine


@pytest.fixture(scope="module")
def clinic(engine):
    return scenario.seed(engine)


def _patient(engine, tenant) -> str:
    with engine.begin() as c:
        return scenario._one(c, 'INSERT INTO patients ("fullName", email) VALUES'
                                " ('Test Patient', 'p@example.test')")


def _invoice(engine, tenant, **values) -> str:
    patient = values.pop("patient", None) or _patient(engine, tenant)
    columns = {"tenantId": tenant, "patientId": patient,
               "invoiceNumber": f"INV-{uuid.uuid4().hex[:8]}",
               "invoiceDate": datetime.now(UTC), "status": "pending", **values}
    names = ", ".join(f'"{k}"' for k in columns)
    marks = ", ".join(f":{k}" for k in columns)
    with engine.begin() as c:
        return scenario._one(c, f"INSERT INTO patient_invoices ({names}) VALUES ({marks})",
                             **columns)


# ------------------------------------------------------------------ the scheduling helpers

def test_jobs_are_off_under_tests():
    assert jobs.disabled()
    assert schedule.start_all.__name__ == "start_all"


def _job_threads():
    return {t.name for t in threading.enumerate()} & set(schedule.LOCKS)


def test_lifespan_starts_no_jobs_under_tests(app):  # noqa: F811
    with TestClient(app):
        assert not _job_threads()


def test_lifespan_starts_and_stops_every_job(app, monkeypatch):  # noqa: F811
    monkeypatch.setattr(jobs, "disabled", lambda *flags: False)
    monkeypatch.setattr(schedule, "job_table", lambda engine: [
        {"name": name, "wait": lambda: 3600, "run": lambda: None, "flags": ()}
        for name in schedule.LOCKS])
    with TestClient(app):
        assert _job_threads() == set(schedule.LOCKS)
    assert not _job_threads()


def test_advisory_lock_is_exclusive(engine):
    with jobs.advisory_lock(engine, 7_259_999) as first:
        assert first is True
        with jobs.advisory_lock(engine, 7_259_999) as second:
            assert second is False
    with jobs.advisory_lock(engine, 7_259_999) as again:
        assert again is True


def test_spawn_runs_under_the_lock_and_stops(engine):
    ran, stop = threading.Event(), threading.Event()
    thread = jobs.spawn("probe", stop, engine, lambda: 0.01, ran.set, 7_259_998)
    assert ran.wait(5)
    stop.set()
    thread.join(5)
    assert not thread.is_alive()


def test_every_job_has_a_lock_and_a_name(engine):
    table = schedule.job_table(engine)
    assert len(table) == 12
    assert {j["name"] for j in table} == set(schedule.LOCKS)
    assert len(set(schedule.LOCKS.values())) == len(schedule.LOCKS)


# ------------------------------------------------------------------ user sessions

def test_session_cleanup_deletes_only_long_expired(engine, clinic):
    user = clinic["users"]["editor"]
    now = datetime.now(UTC)
    ids = {}
    with engine.begin() as c:
        for name, expires in (("old", now - timedelta(days=31)), ("recent", now - timedelta(days=5)),
                              ("live", now + timedelta(days=1))):
            ids[name] = scenario._one(
                c, 'INSERT INTO user_sessions ("userId", "tenantId", "userType", "expiresAt")'
                   " VALUES (:u, :t, 'TENANT', :e)", u=user, t=clinic["tenant"], e=expires)
    assert sessions.purge_expired(engine, now) >= 1
    with engine.connect() as c:
        left = {str(r[0]) for r in c.execute(text("SELECT id FROM user_sessions WHERE id = ANY(CAST(:i AS uuid[]))"),
                                              {"i": list(ids.values())})}
    assert left == {ids["recent"], ids["live"]}


# ------------------------------------------------------------------ IPD draft retention

def test_retention_days_are_clamped():
    assert retention.draft_retention_days(None) == 30
    assert retention.draft_retention_days("2") == 7
    assert retention.draft_retention_days("99999") == 3650
    assert retention.draft_retention_days("45") == 45
    assert retention.draft_retention_days("abc") == 30


def test_retention_purge_runs(engine, monkeypatch):
    assert retention.purge_unused_drafts(engine, 30) >= 0
    monkeypatch.setenv("IPD_RETENTION_JOB_DISABLED", "true")
    assert retention.purge_job(engine) == 0


# ------------------------------------------------------------------ portal payment recovery

def test_release_unpaid_bookings_cancels_an_expired_invoice(engine, clinic):
    now = datetime.now(UTC)
    invoice = _invoice(engine, clinic["tenant"], paymentDeadlineAt=now - timedelta(minutes=10),
                       amountDue="500.00", total="500.00", amountPaid="0.00")
    assert sweeps.release_unpaid_bookings(engine, now) >= 1
    with engine.connect() as c:
        row = c.execute(text('SELECT status, "paymentDeadlineAt", "amountDue" FROM patient_invoices'
                             " WHERE id = :i"), {"i": invoice}).one()
    assert row[0] == "cancelled" and row[1] is None and float(row[2]) == 0


def test_release_leaves_an_invoice_inside_its_deadline(engine, clinic):
    now = datetime.now(UTC)
    invoice = _invoice(engine, clinic["tenant"], paymentDeadlineAt=now + timedelta(minutes=30))
    sweeps.release_unpaid_bookings(engine, now)
    with engine.connect() as c:
        status = c.execute(text("SELECT status FROM patient_invoices WHERE id = :i"),
                           {"i": invoice}).scalar()
    assert status == "pending"


def test_sweep_unsettled_orders_runs(engine, clinic):
    _invoice(engine, clinic["tenant"], paymentProviderOrderId="order_none")  # no gateway keys
    assert sweeps.sweep_unsettled_orders(engine) >= 1


def test_expired_booking_decisions():
    now = datetime.now(UTC)
    assert sweeps.decide_expired_booking("paid", now, now) == "settle"
    assert sweeps.decide_expired_booking("processing", now - timedelta(minutes=60), now) == "wait"
    assert sweeps.decide_expired_booking("processing", now - timedelta(minutes=121), now) == "release"
    assert sweeps.decide_expired_booking("unpaid", now, now) == "release"


# ------------------------------------------------------------------ communication reminders

def test_reminder_rules():
    assert reminders.appointment_reminder_key(100, 130) == "2h"
    assert reminders.appointment_reminder_key(100, 60) is None
    assert reminders.appointment_reminder_key(600, 200) == "24h"
    assert reminders.appointment_reminder_key(-5, 500) is None
    assert reminders.due_reminder_key(2) is None and reminders.due_reminder_key(31) is None
    assert [reminders.due_reminder_key(d) for d in (3, 10, 17, 30)] == [
        "due-1", "due-2", "due-3", "due-3"]
    assert reminders.is_quiet_hour(21) and reminders.is_quiet_hour(6)
    assert not reminders.is_quiet_hour(12) and reminders.is_due_reminder_hour(10)
    ist = reminders.to_ist_parts(datetime(2026, 1, 1, 6, 30, tzinfo=UTC))
    assert ist == {"date": "2026-01-01", "hour": 12, "minutesOfDay": 720}
    assert reminders.format_message_time("14:30:00") == "2:30 PM"
    assert reminders.format_message_date("2026-01-06") == "Tue, 6 Jan 2026"


def test_reminder_tick_claims_a_due_bill_once(engine, clinic):
    invoice = _invoice(engine, clinic["tenant"], invoiceDate=datetime.now(UTC) - timedelta(days=4),
                       amountDue="250.00", total="250.00")
    noon_ist = datetime.now(UTC).replace(hour=6, minute=30)  # 12:00 IST
    first = reminders.tick(engine, noon_ist)
    assert first["dues"] >= 1
    with engine.connect() as c:
        claimed = c.execute(text('SELECT count(*) FROM communication_reminders WHERE'
                                 ' "entityId" = :i'), {"i": invoice}).scalar()
        notified = c.execute(text('SELECT count(*) FROM patient_notifications WHERE'
                                  ' "entityId" = :i AND "entityType" = \'patient_payment_due_reminder\''),
                             {"i": invoice}).scalar()
    assert claimed == 1 and notified == 1
    reminders.tick(engine, noon_ist)  # a second tick sends nothing new for it
    with engine.connect() as c:
        assert c.execute(text('SELECT count(*) FROM communication_reminders WHERE "entityId" = :i'),
                         {"i": invoice}).scalar() == 1


def test_reminder_tick_is_quiet_at_night(engine):
    assert reminders.tick(engine, datetime(2026, 1, 1, 18, 30, tzinfo=UTC)) == {
        "appointments": 0, "dues": 0}  # 00:00 IST


def test_reminder_tick_opt_out(engine, monkeypatch):
    monkeypatch.setenv("COMMUNICATION_REMINDERS_ENABLED", "false")
    assert reminders.tick(engine) == {"appointments": 0, "dues": 0}


# ------------------------------------------------------------------ biomedical alerts

def test_biomedical_daily_check_runs(engine, monkeypatch):
    from app.modules.biomedical_tickets.service import biomedical_tickets_alerts_service as alerts
    alerts.daily_check(engine)
    monkeypatch.setenv("BIOMEDICAL_JOB_ENABLED", "false")
    schedule._biomedical(engine)


# ------------------------------------------------------------------ pharmacy daily jobs

def _medicine(engine, tenant) -> str:
    with engine.begin() as c:
        return scenario._one(
            c, 'INSERT INTO pharmacy_medicines ("tenantId", code, name, "genericName", category,'
               " manufacturer, mrp, \"purchasePrice\", \"sellingPrice\") VALUES (:t, :c, 'Para',"
               " 'Paracetamol', 'Tablet', 'Acme', 10, 5, 8)", t=tenant, c=uuid.uuid4().hex[:8])


def test_pharmacy_expiry_quarantine_and_digest(engine, clinic):
    tenant = clinic["tenant"]
    medicine = _medicine(engine, tenant)
    today = datetime.now(UTC).date()
    with engine.begin() as c:
        expired = scenario._one(
            c, 'INSERT INTO pharmacy_medicine_batches ("tenantId", "medicineId", "batchNo",'
               ' "expiryDate", "stockQty", status, "purchasePrice") VALUES (:t, :m, \'OLD\','
               " :d, 5, 'Active', 5)", t=tenant, m=medicine, d=today - timedelta(days=1))
        scenario._one(
            c, 'INSERT INTO pharmacy_medicine_batches ("tenantId", "medicineId", "batchNo",'
               ' "expiryDate", "stockQty", status, "purchasePrice") VALUES (:t, :m, \'SOON\','
               " :d, 4, 'Active', 5)", t=tenant, m=medicine, d=today + timedelta(days=20))
    note, count = pharmacy.run_expiry_quarantine(engine, tenant)
    assert count == 1 and "1 expired" in note
    with engine.connect() as c:
        assert c.execute(text("SELECT status::text FROM pharmacy_medicine_batches WHERE id = :i"),
                         {"i": expired}).scalar() == "Quarantined"
    note, count = pharmacy.run_near_expiry_digest(engine, tenant, today.isoformat())
    assert count == 1 and "Digest sent" in note


def test_pharmacy_near_expiry_digest_buckets():
    rows = [{"medicineName": "A", "batchNo": "1", "expiryDate": "2026-01-20", "stockQty": 2,
             "stockValue": 10.0},
            {"medicineName": "B", "batchNo": None, "expiryDate": "2026-05-01", "stockQty": 1,
             "stockValue": 4.0}]
    digest = pharmacy.build_near_expiry_digest(rows, "2026-01-01")
    assert digest["totalItems"] == 2 and digest["buckets"][0]["itemCount"] == 1
    assert digest["buckets"][3]["itemCount"] == 1


def test_pharmacy_job_due_rules():
    assert pharmacy.is_job_due("expiry-quarantine", 6, "2026-01-01", None)
    assert not pharmacy.is_job_due("expiry-quarantine", 5, "2026-01-01", None)
    assert not pharmacy.is_job_due("expiry-quarantine", 9, "2026-01-01", "2026-01-01")
    assert pharmacy.local_parts(datetime(2026, 1, 1, 20, 0, tzinfo=UTC)) == ("2026-01-02", 1)


def test_pharmacy_reservation_sweep_and_run_record(engine, clinic):
    tenant = clinic["tenant"]
    now = datetime.now(UTC)
    with engine.begin() as c:
        reservation = scenario._one(
            c, 'INSERT INTO pharmacy_stock_reservations ("tenantId", code, "expiresAt", status)'
               " VALUES (:t, :c, :e, 'Held')", t=tenant, c=uuid.uuid4().hex[:8],
            e=(now - timedelta(hours=1)).replace(tzinfo=None))
    assert pharmacy.expire_due_reservations(engine, tenant, now) == 1
    with engine.connect() as c:
        assert c.execute(text("SELECT status::text FROM pharmacy_stock_reservations WHERE id = :i"),
                         {"i": reservation}).scalar() == "Expired"
    # the tenant's tick records each runnable job once, at the IST hour that makes it due
    today, hour = pharmacy.local_parts(now)
    pharmacy._run_tenant(engine, tenant, today, 23, now)
    with engine.connect() as c:
        jobs_run = {r[0] for r in c.execute(text('SELECT job FROM pharmacy_job_runs WHERE'
                                                 ' "tenantId" = :t'), {"t": tenant})}
    assert set(pharmacy.RUNNABLE) <= jobs_run
    pharmacy._run_tenant(engine, tenant, today, 23, now)  # a second tick the same day: no rerun


def test_pharmacy_refill_reminder_without_patient(engine, clinic):
    assert pharmacy.send_refill_reminder(engine, clinic["tenant"], str(uuid.uuid4()), "Para",
                                         "2026-01-01") is False
    assert pharmacy.run_refill_reminders(engine, clinic["tenant"], "2026-01-01")[1] == 0


def test_pharmacy_cold_chain_and_reports_run(engine, clinic):
    assert pharmacy.run_cold_chain_check(engine, clinic["tenant"])[1] == 0
    assert pharmacy.run_due_reports(engine, datetime.now(UTC)) >= 0


def test_pharmacy_scheduler_opt_out(engine, monkeypatch):
    monkeypatch.setenv("PHARMACY_SCHEDULER_ENABLED", "false")
    assert pharmacy.run_due_jobs(engine) is None


# ------------------------------------------------------------------ infra: CORS, limits, 400

def test_cors_defaults_to_any_origin(app):  # noqa: F811
    client = TestClient(app, raise_server_exceptions=False)
    reply = client.options("/api/v1", headers={"Origin": "https://a.example",
                                               "Access-Control-Request-Method": "GET",
                                               "Access-Control-Request-Headers": "authorization"})
    assert reply.status_code == 200 and reply.headers["access-control-allow-origin"] == "*"
    assert "authorization" in reply.headers["access-control-allow-headers"].lower()


def test_cors_origins_from_the_environment(monkeypatch):
    from app.main import cors_origins
    monkeypatch.setenv("CORS_ORIGINS", "https://a.example, https://b.example")
    assert cors_origins() == ["https://a.example", "https://b.example"]
    monkeypatch.delenv("CORS_ORIGINS")
    assert cors_origins() == ["*"]


def test_body_limits_answer_413_in_the_error_envelope(app):  # noqa: F811
    client = TestClient(app, raise_server_exceptions=False)
    big = b"x" * (4 * 1024 * 1024 + 1)
    reply = client.post("/api/v1/settings/tax-rates", content=big,
                        headers={"content-type": "application/json"})
    assert reply.status_code == 413
    assert reply.json() == {"statusCode": 413, "message": "Request body is too large",
                            "data": None, "error": "VALIDATION_ERROR"}
    # multipart is not limited here: NestJS answers 401 first, the upload routes own the rest
    huge = b"x" * (10 * 1024 * 1024 + 1)
    assert client.post("/api/v1/settings/tax-rates", content=huge,
                       headers={"content-type": "multipart/form-data; boundary=b"}
                       ).status_code == 401


def test_chunked_body_over_the_limit_is_refused():
    from app.common.interceptors.body_limit import BodyLimitMiddleware
    from app.common.filters.errors import install_error_handlers
    from fastapi import Request
    small = FastAPI()
    install_error_handlers(small)
    small.add_middleware(BodyLimitMiddleware)

    @small.post("/echo")
    async def echo(request: Request):
        return {"size": len(await request.body())}

    def chunks(count):
        for _ in range(count):
            yield b"x" * (1024 * 1024)

    client = TestClient(small, raise_server_exceptions=False)
    assert client.post("/echo", content=chunks(3)).json() == {"size": 3 * 1024 * 1024}
    reply = client.post("/echo", content=chunks(5))
    assert reply.status_code == 413 and reply.json()["message"] == "Request body is too large"


def test_request_validation_errors_are_400_not_422(settings=None):
    from fastapi import Query

    from app.common.filters.errors import install_error_handlers
    small = FastAPI()
    install_error_handlers(small)

    @small.get("/n")
    def number(n: int = Query()):
        return n

    reply = TestClient(small).get("/n?n=abc")
    assert reply.status_code == 400
    assert reply.json()["error"] == "VALIDATION_ERROR" and reply.json()["data"] is None


def test_due_reminder_goes_out_with_template_values_and_source(engine, clinic, monkeypatch):
    invoice = _invoice(engine, clinic["tenant"], invoiceDate=datetime.now(UTC) - timedelta(days=4),
                       amountDue="250.00", total="400.00")
    seen = []
    monkeypatch.setattr(reminders.sending, "send_for_event",
                        lambda *a, **k: seen.append((a, k)))
    assert reminders.send_payment_due_reminder(engine, invoice, 4) is True
    args, kwargs = seen[0]
    assert args[2] == "payment_due_reminder"
    assert kwargs["source"] == "communication_reminders"
    assert kwargs["entity_type"] == "patient_invoice" and kwargs["entity_id"] == invoice
    assert kwargs["values"]["daysOutstanding"] == "4"
    assert kwargs["values"]["amountDue"] == "₹250" or kwargs["values"]["amountDue"].startswith("₹250")
    assert kwargs["values"]["totalAmount"].startswith("₹400")
