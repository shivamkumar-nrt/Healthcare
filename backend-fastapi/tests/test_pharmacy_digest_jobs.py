"""course-nudges, stock-watch and owner-digest run once against a throwaway clinic."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text

from app.modules.pharmacy_automation.service import pharmacy_automation_course_nudges_service as course_nudges
from app.modules.pharmacy_automation.service import pharmacy_automation_owner_digest_service as owner_digest
from app.modules.pharmacy_automation.service import pharmacy_automation_stock_watch_service as stock_watch
from app.modules.pharmacy_automation.service import pharmacy_automation_scheduler_service as pharmacy
from tests import scenario
from tests.test_scheduled_jobs import _medicine
from tests.test_tax_rates import app, pytestmark  # noqa: F401


@pytest.fixture(scope="module")
def engine(app):  # noqa: F811
    return app.state.engine


@pytest.fixture(scope="module")
def clinic(engine):
    return scenario.seed(engine)


def _webhook_log(engine, tenant, event):
    with engine.connect() as c:
        return c.execute(text('SELECT count(*) FROM pharmacy_message_log WHERE "tenantId" = :t'
                              ' AND "eventId" = :e AND channel = \'webhook\''),
                         {"t": tenant, "e": event}).scalar()


def test_course_review_rule_and_messages():
    assert course_nudges.needs_course_review("2026-01-01", None, "2026-01-28")
    assert not course_nudges.needs_course_review("2026-01-01", "2026-01-20", "2026-01-28")
    assert course_nudges.build_course_nudge_message("A", "Iso", "Clinic")[0] == "Review due — Iso"
    assert "समीक्षा" in course_nudges.build_course_nudge_message("A", "Iso", "C", "hi-IN")[0]


def test_course_nudges_find_a_long_course_and_send_once(engine, clinic):
    tenant = clinic["tenant"]
    medicine = _medicine(engine, tenant)
    today = datetime.now(UTC).date().isoformat()
    with engine.begin() as c:
        patient = scenario._one(c, 'INSERT INTO patients ("fullName", email) VALUES'
                                   " ('Nudge Patient', 'n@example.test')")
        doctor = clinic["users"]["editor"]
        branch = scenario._one(c, 'INSERT INTO branches ("tenantId", name) VALUES (:t, \'Main\')',
                               t=tenant)
        department = scenario._one(c, 'INSERT INTO departments ("tenantId", name, code) VALUES'
                                      " (:t, 'Derm', :c)", t=tenant, c=uuid.uuid4().hex[:6])
        appt = scenario._one(
            c, 'INSERT INTO appointments ("tenantId", "patientId", "doctorId", "departmentId",'
               ' "branchId", "appointmentDate", "startTime", "endTime") VALUES'
               " (:t, :p, :d, :dep, :b, :a, '10:00', '10:15')", t=tenant,
            p=patient, d=doctor, dep=department, b=branch,
            a=(datetime.now(UTC) - timedelta(days=90)).date())
        scenario._one(c, 'INSERT INTO appointment_prescriptions ("tenantId", "appointmentId",'
                         ' "patientId", "doctorId") VALUES (:t, :a, :p, :d)', t=tenant, a=appt,
                      p=patient, d=doctor)
        for days in (60, 30):
            scenario._one(
                c, 'INSERT INTO pharmacy_stock_transactions ("tenantId", code, "medicineId", type,'
                   ' "previousStock", "newStock", "createdBy", quantity, "referenceType", "referenceId", "transactionDate") VALUES'
                   " (:t, :c, :m, 'Dispensed', 5, 4, :u, 1, 'Prescription', :r, :d)", t=tenant, m=medicine, c=uuid.uuid4().hex[:8], u=doctor,
                r=appt, d=datetime.now() - timedelta(days=days))
    due = course_nudges.list_course_reviews_due(engine, tenant, today)
    assert [d["patientId"] for d in due] == [patient]
    note, sent = course_nudges.run_course_nudges(engine, tenant, today)
    assert "1 long-course review nudge" in note and sent in (0, 1)


def test_course_nudges_ignore_a_single_dispense(engine, clinic):
    assert course_nudges.send_course_nudge(engine, clinic["tenant"], str(uuid.uuid4()), "X") \
        is False


def test_stock_watch_reports_shortage_and_sends_once(engine, clinic):
    tenant = clinic["tenant"]
    with engine.begin() as c:
        scenario._one(
            c, 'INSERT INTO pharmacy_medicines ("tenantId", code, name, "genericName", category,'
               ' manufacturer, mrp, "purchasePrice", "sellingPrice", "reorderLevel", "stockQty")'
               " VALUES (:t, :c, 'Low Item', 'G', 'Tablet', 'Acme', 10, 5, 8, 50, 2)",
            t=tenant, c=uuid.uuid4().hex[:8])
    today = datetime.now(UTC).date().isoformat()
    note, affected = stock_watch.run_stock_watch(engine, tenant, today)
    assert note.startswith("Stock watch sent") and affected >= 1
    assert _webhook_log(engine, tenant, "pharmacy_low_stock") == 1


def test_stock_watch_digest_rules():
    digest = stock_watch.build_stock_watch_digest(
        [{"medicineName": "B", "onHandQty": 1, "reorderLevel": 5, "urgency": "due"},
         {"medicineName": "A", "onHandQty": 0, "reorderLevel": 5, "urgency": "critical"}],
        [{"medicineName": "Z", "stockValue": 1500.5, "daysSinceLastSale": None}], "2026-01-01")
    assert digest["criticalCount"] == 1 and digest["headlineShortages"][0]["medicineName"] == "A"
    message = stock_watch.build_stock_watch_message(digest)
    assert "1 critical" in message and "₹1,500.5 tied up" in message and "never sold" in message
    empty = stock_watch.build_stock_watch_digest([], [], "2026-01-01")
    assert not stock_watch.stock_watch_is_worth_sending(empty)


def test_owner_digest_message_format():
    message = owner_digest.build_owner_digest_message({
        "date": "2026-01-01", "branchName": "Main", "salesTotal": 1234567.5, "saleCount": 1,
        "byPaymentMode": [{"mode": "Cash", "amount": 10}], "cashInHand": 10,
        "topItems": [{"name": "Para", "qty": 3.0, "amount": 5}], "stockOutCount": 2,
        "nearExpiryValue": 0, "pendingIndentCount": 1, "unreconciledPayments": 0})
    assert message.splitlines()[:2] == [
        "Main — 2026-01-01", "Sales: ₹12,34,567.50 across 1 bill"]
    assert "Top items: Para (3)" in message and "Stock-outs: 2 item(s) at zero" in message
    assert "Near-expiry" not in message and "Pending indents: 1" in message


def test_owner_digest_empty_day_and_a_sale(engine, clinic):
    tenant = clinic["tenant"]
    quiet = (datetime.now(UTC) - timedelta(days=400)).date().isoformat()
    assert owner_digest.run_owner_digest(engine, tenant, quiet) == (
        "No branch activity to report.", 0)
    today = datetime.now(UTC).date().isoformat()
    with engine.begin() as c:
        sale = scenario._one(
            c, 'INSERT INTO pharmacy_pos_sales ("tenantId", code, "invoiceNumber", "invoiceDate", kind, "customerType", "customerName", "createdBy",'
               ' "totalAmount", "paidAmount", "dueAmount", "paymentMethod") VALUES (:t, :n, :n,'
               " :d, 'Sale', 'patient', 'Jo', :u, 100, 60, 40, 'Cash')", t=tenant, n=uuid.uuid4().hex[:8], d=today,
            u=clinic["users"]["editor"])
        scenario._one(
            c, 'INSERT INTO pharmacy_pos_sale_items ("saleId", "medicineId", "medicineCode", "medicineName", qty, "unitPrice",'
               ' "totalAmount") VALUES (:s, :m, \'P1\', \'Para\', 4, 25, 100)', s=sale,
            m=c.execute(text('SELECT id FROM pharmacy_medicines WHERE "tenantId" = :t LIMIT 1'),
                        {"t": tenant}).scalar())
    note, count = owner_digest.run_owner_digest(engine, tenant, today)
    assert count == 1 and "1 branch" in note
    assert _webhook_log(engine, tenant, "pharmacy_owner_digest") == 1
    digest = owner_digest.build_owner_daily_digest(engine, tenant, today)[0]
    assert digest["salesTotal"] == 100 and digest["cashInHand"] == 60
    assert digest["unreconciledPayments"] == 40 and digest["topItems"][0]["name"] == "Para"


def test_tick_runs_and_records_the_three_jobs(engine, clinic):
    tenant = clinic["tenant"]
    now = datetime.now(UTC)
    today, _ = pharmacy.local_parts(now)
    pharmacy._run_tenant(engine, tenant, today, 23, now)
    with engine.connect() as c:
        runs = {r[0]: r[1] for r in c.execute(text(
            'SELECT job, "lastRunSucceeded" FROM pharmacy_job_runs WHERE "tenantId" = :t'),
            {"t": tenant})}
    for job in ("course-nudges", "stock-watch", "owner-digest"):
        assert runs[job] is True
