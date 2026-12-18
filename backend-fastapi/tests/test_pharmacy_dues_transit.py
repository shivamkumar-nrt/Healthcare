"""dues-watch, transit-watch, the digest webhook leg, the refill confirm link and the system
activity row, each run once against a throwaway clinic. Setup: see test_tax_rates.py."""

import hashlib
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text

from app.modules.pharmacy_automation.service import pharmacy_automation_dues_watch_service as dues_watch
from app.modules.pharmacy_automation.service import pharmacy_automation_refill_link_service as refill_link
from app.modules.pharmacy_automation.service import pharmacy_automation_transit_watch_service as transit_watch
from app.modules.pharmacy_automation.service import pharmacy_automation_scheduler_service as pharmacy
from app.modules.pharmacy_public.service import pharmacy_public_service as public
from tests import scenario
from tests.test_tax_rates import app, pytestmark  # noqa: F401


@pytest.fixture(scope="module")
def engine(app):  # noqa: F811
    return app.state.engine


@pytest.fixture(scope="module")
def clinic(engine):
    return scenario.seed(engine)


def _count(engine, sql, **params) -> int:
    with engine.connect() as c:
        return c.execute(text(sql), params).scalar()


def test_dues_digest_rules_and_text():
    settings = pharmacy.alert_settings(None)
    customers = [
        {"customerName": "Asha", "outstanding": 900.0, "oldestDays": 40, "billCount": 1},
        {"customerName": "Small", "outstanding": 100.0, "oldestDays": 90, "billCount": 1},
        {"customerName": "Fresh", "outstanding": 5000.0, "oldestDays": 2, "billCount": 1}]
    suppliers = [{"supplierName": "Acme", "bills": [
        {"outstanding": 300, "daysToDue": -2}, {"outstanding": 200, "daysToDue": 2},
        {"outstanding": 50, "daysToDue": 9}, {"outstanding": 70, "daysToDue": None}]}]
    digest = dues_watch.build_digest(customers, suppliers, settings, "2026-01-10")
    assert digest["customers"]["count"] == 1 and digest["customers"]["total"] == 900
    assert digest["suppliers"]["overdueTotal"] == 300 and digest["suppliers"]["dueSoonTotal"] == 200
    title, message = dues_watch.build_message(digest, settings)
    assert title == "Dues: 1 customer due(s), 1 supplier(s) to pay"
    assert "Customers owing ₹500+ for 30+ day(s): 1, ₹900 in all" in message
    assert "• Asha — ₹900, oldest 40 day(s)" in message
    assert "Supplier bills overdue or due within 3 day(s): ₹500 (₹300 overdue)" in message
    assert "• Acme — ₹500, 2 day(s) overdue" in message
    off = {**settings, "customerDues": {**settings["customerDues"], "enabled": False},
           "supplierDues": {**settings["supplierDues"], "enabled": False}}
    assert not dues_watch.is_worth_sending(dues_watch.build_digest(customers, suppliers, off, "x"))


def test_dues_watch_run(engine, clinic):
    tenant, user = clinic["tenant"], clinic["users"]["editor"]
    today = datetime.now(UTC).date()
    with engine.begin() as c:
        scenario._one(
            c, 'INSERT INTO pharmacy_pos_sales ("tenantId", code, "customerType", "customerName",'
               ' "paymentMethod", "createdBy", "invoiceDate", "totalAmount", "paidAmount",'
               ' "dueAmount", "paymentStatus") VALUES (:t, :c, \'walkin\', \'Ravi\', \'Cash\','
               " :u, :d, 1000, 100, 900, 'Partial')",
            t=tenant, c=uuid.uuid4().hex[:8], u=user, d=datetime.now(UTC) - timedelta(days=45))
        supplier = scenario._one(
            c, 'INSERT INTO pharmacy_suppliers ("tenantId", code, name) VALUES (:t, :c, \'Acme\')',
            t=tenant, c=uuid.uuid4().hex[:8])
        scenario._one(
            c, 'INSERT INTO pharmacy_supplier_bills ("tenantId", code, "supplierId",'
               ' "supplierBillNo", "billDate", "createdBy", "dueDate", "totalAmount",'
               " \"paidAmount\") VALUES (:t, :c, :s, 'B1', :bd, :u, :due, 300, 0)",
            t=tenant, c=uuid.uuid4().hex[:8], s=supplier, u=user,
            bd=today - timedelta(days=30), due=today - timedelta(days=1))
    settings = pharmacy.alert_settings(None)
    note, affected = dues_watch.run_dues_watch(engine, tenant, today.isoformat(), settings)
    assert note == "Dues digest sent — 1 customer(s), 1 supplier(s)." and affected == 2
    assert "Ravi" not in note
    # The webhook leg is logged (skipped here: the clinic has no notification settings).
    assert _count(engine, 'SELECT count(*) FROM pharmacy_message_log WHERE "tenantId" = :t'
                          " AND \"eventId\" = 'pharmacy_dues_outstanding' AND channel::text ="
                          " 'webhook'", t=tenant) == 1
    quiet = {**settings, "customerDues": {**settings["customerDues"], "enabled": False},
             "supplierDues": {**settings["supplierDues"], "enabled": False}}
    assert dues_watch.run_dues_watch(engine, tenant, today.isoformat(), quiet) == (
        "No dues past the thresholds — digest suppressed.", 0)


def test_transit_digest_rules_and_text():
    settings = pharmacy.alert_settings(None)
    now = datetime(2026, 1, 10, tzinfo=UTC)
    rows = [{"code": "TR-2", "medicineName": "Para", "quantity": "5", "fromName": "Main",
             "toName": "Branch", "dispatchedAt": "2026-01-05T00:00:00.000Z"},
            {"code": "TR-1", "medicineName": "Cef", "quantity": 2, "fromName": None,
             "toName": None, "dispatchedAt": None},
            {"code": "TR-3", "medicineName": "New", "quantity": 1, "fromName": "A", "toName": "B",
             "dispatchedAt": "2026-01-09T00:00:00.000Z"}]
    digest = transit_watch.build_digest(rows, settings, now, "2026-01-10")
    assert digest["count"] == 2 and digest["undatedCount"] == 1
    assert [r["code"] for r in digest["headline"]] == ["TR-1", "TR-2"]
    title, message = transit_watch.build_message(digest, settings)
    assert title == "Transfers overdue: 2 still in transit"
    assert message.startswith("Stock transfers in transit 3+ day(s) as of 2026-01-10: 2"
                              " (1 with no dispatch date)")
    assert "• TR-2 — Para × 5, Main → Branch, 5 day(s) on the road" in message
    assert "• TR-1 — Cef × 2, Unknown → Unknown, no dispatch date" in message
    assert message.endswith("Receive them at the destination counter, or record the shortfall.")


def test_transit_watch_run(engine, clinic):
    tenant, user = clinic["tenant"], clinic["users"]["editor"]
    with engine.begin() as c:
        branch = scenario._one(c, 'INSERT INTO branches (name, "tenantId") VALUES (\'B\', :t)',
                               t=tenant)
        counter = scenario._one(
            c, 'INSERT INTO pharmacy_locations ("tenantId", name, code, "branchId", "stockMode") VALUES'
               " (:t, 'Counter', :c, :b, 'independent')", t=tenant, c=uuid.uuid4().hex[:8], b=branch)
        medicine = scenario._one(
            c, 'INSERT INTO pharmacy_medicines ("tenantId", code, name, "genericName", category,'
               " manufacturer, mrp, \"purchasePrice\", \"sellingPrice\") VALUES (:t, :c, 'Para',"
               " 'Paracetamol', 'Tablet', 'Acme', 10, 5, 8)", t=tenant, c=uuid.uuid4().hex[:8])
        batch = scenario._one(
            c, 'INSERT INTO pharmacy_medicine_batches ("tenantId", "medicineId", "batchNo",'
               ' "expiryDate", "stockQty", status, "purchasePrice") VALUES (:t, :m, \'T1\','
               " '2099-01-01', 5, 'Active', 5)", t=tenant, m=medicine)
        scenario._one(
            c, 'INSERT INTO pharmacy_stock_transfers ("tenantId", code, "medicineId",'
               ' "destinationPharmacyId", quantity, "createdBy", "batchId", status,'
               ' "dispatchedAt") VALUES (:t, \'TR-9\', :m, :d, 4, :u, :b, \'In Transit\', :at)',
            t=tenant, m=medicine, d=counter, u=user, b=batch,
            at=datetime.now(UTC) - timedelta(days=6))
    now = datetime.now(UTC)
    settings = pharmacy.alert_settings(None)
    note, affected = transit_watch.run_transit_watch(
        engine, tenant, now.date().isoformat(), settings, now)
    assert note == "Transit digest sent for 1 transfer(s)." and affected == 1
    assert _count(engine, 'SELECT count(*) FROM pharmacy_message_log WHERE "tenantId" = :t'
                          " AND \"eventId\" = 'pharmacy_transfer_overdue' AND channel::text ="
                          " 'webhook'", t=tenant) == 1
    off = {**settings, "transitOverdue": {"enabled": False, "olderThanDays": 3}}
    assert transit_watch.run_transit_watch(engine, tenant, "2026-01-01", off, now)[1] == 0


def test_both_jobs_are_registered_and_stamped(engine, clinic):
    assert {"dues-watch", "transit-watch"} <= set(pharmacy.RUNNABLE)
    settings = pharmacy.alert_settings(None)
    assert pharmacy.is_job_enabled("dues-watch", settings)
    off = {**settings, "transitOverdue": {"enabled": False, "olderThanDays": 3}}
    assert not pharmacy.is_job_enabled("transit-watch", off)
    both_off = {**settings, "customerDues": {**settings["customerDues"], "enabled": False},
                "supplierDues": {**settings["supplierDues"], "enabled": False}}
    assert not pharmacy.is_job_enabled("dues-watch", both_off)
    now = datetime.now(UTC)
    today, _ = pharmacy.local_parts(now)
    pharmacy._run_tenant(engine, clinic["tenant"], today, 23, now)
    assert _count(engine, 'SELECT count(*) FROM pharmacy_job_runs WHERE "tenantId" = :t AND job'
                          " IN ('dues-watch', 'transit-watch')", t=clinic["tenant"]) == 2


def test_refill_confirm_link(engine, clinic, monkeypatch):
    tenant = clinic["tenant"]
    with engine.begin() as c:
        patient = scenario._one(c, 'INSERT INTO patients ("fullName") VALUES (\'Asha\')')
    monkeypatch.delenv("ROOT_DOMAIN", raising=False)
    monkeypatch.delenv("NEXT_PUBLIC_ROOT_DOMAIN", raising=False)
    assert refill_link.issue_confirm_link(engine, tenant, patient, "Para", "2026-02-01") is None
    monkeypatch.setenv("ROOT_DOMAIN", "example.test")
    url = refill_link.issue_confirm_link(engine, tenant, patient, "Para", "2026-02-01")
    with engine.connect() as c:
        slug = c.execute(text("SELECT slug FROM tenants WHERE id = :t"), {"t": tenant}).scalar()
    assert url.startswith(f"https://{slug}.example.test/refill/")
    token = url.rsplit("/", 1)[1]
    assert len(token) == 64
    assert _count(engine, 'SELECT count(*) FROM pharmacy_refill_confirmations WHERE "tokenHash"'
                          " = :h AND \"tenantId\" = :t",
                  h=hashlib.sha256(token.encode()).hexdigest(), t=tenant) == 1
    with engine.connect() as c:
        assert refill_link.already_linked(c, tenant, patient, "Para", "2026-02-01")
        assert not refill_link.already_linked(c, tenant, patient, "Para", "2026-03-01")
    # The public confirm route accepts the token the reminder minted.
    assert public.confirm(engine, token)["medicineName"] == "Para"
    title, message = pharmacy.build_refill_reminder_message("Asha", "Para", "2026-02-01", "Clinic",
                                                            "en", url)
    assert message.splitlines()[-1] == f"Tap here and Clinic pharmacy will have it ready: {url}"
    assert "Reply to this message" in pharmacy.build_refill_reminder_message(
        "Asha", "Para", "2026-02-01", "Clinic")[1]


def test_quarantine_writes_a_system_activity_row(engine):
    other = scenario.seed(engine)["tenant"]
    with engine.begin() as c:
        medicine = scenario._one(
            c, 'INSERT INTO pharmacy_medicines ("tenantId", code, name, "genericName", category,'
               " manufacturer, mrp, \"purchasePrice\", \"sellingPrice\") VALUES (:t, :c, 'Para',"
               " 'Paracetamol', 'Tablet', 'Acme', 10, 5, 8)", t=other, c=uuid.uuid4().hex[:8])
        scenario._one(
            c, 'INSERT INTO pharmacy_medicine_batches ("tenantId", "medicineId", "batchNo",'
               ' "expiryDate", "stockQty", status, "purchasePrice") VALUES (:t, :m, \'OLD\','
               " :d, 5, 'Active', 5)", t=other, m=medicine,
            d=datetime.now(UTC).date() - timedelta(days=1))
    assert pharmacy.run_expiry_quarantine(engine, other)[1] == 1
    assert _count(engine, 'SELECT count(*) FROM activity_logs WHERE "tenantId" = :t AND'
                          " \"entityType\" = 'pharmacy_expiry_quarantine' AND"
                          ' "actorUserId" = :a', t=other, a="00000000-0000-0000-0000-000000000000") == 1
