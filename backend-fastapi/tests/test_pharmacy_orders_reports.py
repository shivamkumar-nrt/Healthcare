"""Day-end position, customer credit ledger and ops KPIs, against both servers."""

import re
from datetime import date, datetime, timedelta

import pytest

from tests import pharmacy_core as core

TODAY = date.today()


def day(offset):
    return str(TODAY + timedelta(days=offset))


def run(client, engine):
    clinic = core.clinic(engine)
    other = core.clinic(engine)
    tenant, branch = clinic["tenant"], clinic["branch"]
    director = clinic["users"]["director"]

    def patient(name):
        found = core.add(engine, "patients", fullName=name,
                         patientNumber=f"P-{core.new_id()[:8]}")
        core.add(engine, "patient_tenant_links", patientId=found, tenantId=tenant)
        return found

    asha, ravi = patient("Asha"), patient("Ravi")
    shop = core.add(engine, "pharmacy_locations", tenantId=tenant, name="Shop", code="SHOP",
                    branchId=branch, stockMode="independent")
    count = [0]

    def sale(offset, total, paid, due, status, patient_id=None, kind="Sale", mobile=None,
             name="Walk-in", wallet=0, items=2, pharmacy=None, **extra):
        count[0] += 1
        return core.add(
            engine, "pharmacy_pos_sales", tenantId=tenant, code=f"S{count[0]}",
            invoiceNumber=f"INV-{count[0]}", invoiceDate=day(offset), kind=kind,
            customerType="patient" if patient_id else "walkin", customerName=name,
            customerMobile=mobile, paymentMethod="Cash", createdBy=director,
            totalAmount=total, paidAmount=paid, dueAmount=due, paymentStatus=status,
            walletAmount=wallet, itemCount=items, patientId=patient_id, branchId=branch,
            pharmacyId=pharmacy, **extra)

    first = sale(0, 500, 200, 300, "Partial", asha, name="Asha", wallet=50, items=3,
                 pharmacy=shop)
    sale(-40, 1000, 0, 1000, "Pending", mobile="9990001111", name="Walker")
    sale(-100, 400, 200, 200, "Partial", asha, name="Asha")
    sale(-5, 700, 700, 0, "Paid", ravi, name="Ravi", items=5)
    adjustment = sale(0, 90, 90, 0, "Paid", kind="Adjustment")
    sale(-120, 60, 0, 60, "Pending", name="Nameless")

    def tender(sale_id, method, amount, entry="Sale", on=None):
        core.add(engine, "pharmacy_pos_sale_payments", tenantId=tenant, saleId=sale_id,
                 method=method, amount=amount, entryType=entry, collectedOn=on)

    tender(first, "Cash", 200)
    tender(first, "Cash", -50, "Refund", day(0))
    tender(first, "UPI", 125.5, on=day(0))
    tender(first, "Card", 40, on=day(2))
    tender(adjustment, "Card", 90)
    note = core.add(engine, "pharmacy_credit_notes", tenantId=tenant, noteNumber="CN-1",
                    financialYear="2026-27", noteDate=day(0), saleId=first, customerName="Asha",
                    createdByUserId=director, refundedAmount=30, refundMethod="cash",
                    branchId=branch)
    noted = core.add(engine, "pharmacy_credit_notes", tenantId=tenant, noteNumber="CN-2",
                     financialYear="2026-27", noteDate=day(1), saleId=first, customerName="Asha",
                     createdByUserId=director, adjustedAgainstDueAmount=40, branchId=branch)
    core.add(engine, "pharmacy_credit_note_refunds", tenantId=tenant, creditNoteId=noted,
             amount=25, method="upi", refundedOn=day(0))
    core.add(engine, "pharmacy_credit_note_refunds", tenantId=tenant, creditNoteId=noted,
             amount=10, method="Wallet", refundedOn=day(0))
    del note
    for offset, who in ((-3, asha), (-2, asha), (-1, ravi)):
        core.add(engine, "patient_communications", tenantId=tenant, patientId=who,
                 channel="SMS", direction="OUTBOUND", title="Refill",
                 templateKey="pharmacy_refill_reminder",
                 occurredAt=datetime.combine(TODAY + timedelta(days=offset),
                                             datetime.min.time().replace(hour=10)))
    core.add(engine, "pharmacy_medicines", tenantId=tenant, code="M1", name="Arnica",
             genericName="a", category="Tablet", manufacturer="X", batchNo="",
             expiryDate="2028-01-31", purchasePrice=4, mrp=9, sellingPrice=8, gstPercent=12,
             reorderLevel=5, minStockLevel=0, maxStockLevel=0, stockQty=0, status="Out of Stock")
    medicine = core.add(engine, "pharmacy_medicines", tenantId=tenant, code="M2", name="Bella",
                        genericName="b", category="Tablet", manufacturer="X", batchNo="",
                        expiryDate="2028-01-31", purchasePrice=4, mrp=9, sellingPrice=8,
                        gstPercent=12, reorderLevel=5, minStockLevel=0, maxStockLevel=0,
                        stockQty=10)
    for number, offset, qty in (("N-1", 20, 10), ("N-2", 400, 5)):
        core.add(engine, "pharmacy_medicine_batches", tenantId=tenant, medicineId=medicine,
                 batchNo=number, expiryDate=day(offset), stockQty=qty, purchasePrice=2.5)
    call = core.Calls(client, clinic, names={asha: "<asha>", ravi: "<ravi>", shop: "<shop>",
                                             first: "<first>"})

    for name, path in (("day-end", "/reports/day-end"),
                       ("credit", "/reports/patient-credit"),
                       ("kpi", "/reports/ops-kpi")):
        call(name, "GET", path)
        call(f"{name} foreign", "GET", path, clinic=other)
        call(f"{name} reader", "GET", path, who="reader")
    call("day-end date", "GET", f"/reports/day-end?date={day(0)}&branchId={branch}")
    call("day-end later", "GET", f"/reports/day-end?date={day(1)}")
    call("day-end pharmacy", "GET", f"/reports/day-end?pharmacyId={shop}")
    call("day-end empty", "GET", "/reports/day-end?date=2000-01-01")
    call("day-end bad", "GET", "/reports/day-end?date=x&branchId=y&pharmacyId=z")
    call("day-end foreign branch", "GET", f"/reports/day-end?branchId={core.new_id()}")
    call("credit asof", "GET", f"/reports/patient-credit?asOf={day(30)}&branchId={branch}")
    call("credit min", "GET", "/reports/patient-credit?minOutstanding=250")
    call("credit bad", "GET", "/reports/patient-credit?asOf=x&branchId=y&minOutstanding=-1")
    call("credit text", "GET", "/reports/patient-credit?minOutstanding=abc")
    call("kpi range", "GET", f"/reports/ops-kpi?dateFrom={day(-10)}&dateTo={day(0)}")
    call("kpi branch", "GET", f"/reports/ops-kpi?branchId={branch}&dateFrom={day(-200)}")
    call("kpi bad", "GET", "/reports/ops-kpi?dateFrom=x&dateTo=y&branchId=z")
    call("kpi costs", "GET", "/reports/ops-kpi", who="director")
    return [(step, status, re.sub(r"x", "x", str(0)) and body) for step, status, body in call.log]


@pytest.fixture(scope="module")
def app():
    return core.app_fixture()


@pytest.fixture(scope="module")
def ours(app):
    return core.results_of(run, app)


def test_statuses(ours):
    for step in ("day-end", "credit", "kpi", "day-end date", "credit asof", "kpi range"):
        assert ours[step][0] == 200, (step, ours[step])
    assert ours["day-end"][1]["data"]["billCount"] == 1
    assert ours["credit"][1]["data"]["totals"]["customers"] == 3


def test_same_as_nest(app, ours):
    core.compare(run, app, ours)
