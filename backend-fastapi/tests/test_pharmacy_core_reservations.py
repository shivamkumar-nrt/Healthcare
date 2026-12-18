"""Reservations and the credit-note register, against FastAPI and the live NestJS."""

import pytest

from tests import pharmacy_core as core
from tests.test_pharmacy_core_gstr import sale
from tests.test_pharmacy_core_stores import stocked


def seed(engine, clinic):
    tenant = clinic["tenant"]
    medicine, (batch, _) = stocked(engine, clinic, "Arnica", "W1")
    core.sql(engine, 'UPDATE pharmacy_medicines SET "salesUnitLabel" = \'Tablet\','
                     ' "unitsPerPurchaseUnit" = 10 WHERE id = :i', i=medicine)
    holds = []
    for code, status, paid, day in (("RSV-1", "Held", "not_requested", "01"),
                                    ("RSV-2", "Held", "not_requested", "02"),
                                    ("RSV-3", "Collected", "paid", "03"),
                                    ("RSV-4", "Expired", "not_requested", "04")):
        hold = core.add(engine, "pharmacy_stock_reservations", tenantId=tenant, code=code,
                        status=status, paymentStatus=paid, customerName="Asha",
                        branchId=clinic["branch"], expiresAt="2027-05-01 10:00:00",
                        totalAmount=50, createdAt=f"2025-05-{day} 10:00:00")
        core.add(engine, "pharmacy_stock_reservation_items", tenantId=tenant, reservationId=hold,
                 medicineId=medicine, medicineCode="M", medicineName="Arnica", batchId=batch,
                 batchNo="B1", expiryDate="2028-01-31", qty=2, unitPrice=25, amount=50)
        holds.append(hold)
    core.add(engine, "pharmacy_payment_links", tenantId=tenant, subjectType="reservation",
             subjectId=holds[1], providerLinkId=core.new_id(), amount=50)
    sold = sale(engine, clinic, medicine, "P-1", (("3004", 12, 100, 6, "Arnica"),),
                totalAmount=112)
    for number, day, method, refunded in (("CN-1", "2025-05-10", "Cash", 20),
                                          ("CN-2", "2025-05-11", "Adjust against due", 5),
                                          ("CN-3", "2025-05-11", "UPI", 0)):
        note = core.add(engine, "pharmacy_credit_notes", tenantId=tenant, noteNumber=number,
                        financialYear="2025-26", noteDate=day, branchId=clinic["branch"],
                        saleId=sold, customerName="Asha", totalAmount=56, refundMethod=method,
                        refundedAmount=refunded, createdByUserId=core.new_id())
        core.add(engine, "pharmacy_credit_note_items", tenantId=tenant, creditNoteId=note,
                 medicineId=medicine, medicineName="Arnica", qty=1, gstPercent=12,
                 taxableValue=50, cgstAmount=3, sgstAmount=3, totalAmount=56)
    core.add(engine, "pharmacy_credit_note_refunds", tenantId=tenant, creditNoteId=note,
             amount=5, method="Card", refundedOn="2025-05-11")
    return holds, sold


def run(client, engine):
    clinic = core.clinic(engine, "tenant:pharmacy.billing:payment")
    other = core.clinic(engine, "tenant:pharmacy.billing:payment")
    call = core.Calls(client, clinic)
    (one, two, collected, expired), sold = seed(engine, clinic)
    base = "/reservations"

    call("list", "GET", base)
    call("list filtered", "GET", f"{base}?status=Held&branchId={clinic['branch']}")
    call("list bad", "GET", f"{base}?status=x&patientId=1&zz=1")
    call("list foreign", "GET", base, clinic=other)
    call("list reader", "GET", base, who="reader")

    call("paid bad id", "POST", f"{base}/x/paid", json={})
    call("paid bad both", "POST", f"{base}/x/paid", json={"reference": 1})
    call("paid bad body", "POST", f"{base}/{one}/paid", json={"reference": 1, "zz": 1})
    call("paid missing", "POST", f"{base}/{core.new_id()}/paid", json={})
    call("paid foreign", "POST", f"{base}/{one}/paid", clinic=other, json={})
    call("paid reader", "POST", f"{base}/{one}/paid", who="reader", json={})
    call("paid", "POST", f"{base}/{one}/paid", json={"reference": "  UTR-1  "})
    call("paid again", "POST", f"{base}/{one}/paid", json={})
    call("paid expired", "POST", f"{base}/{expired}/paid", json={})

    call("release bad", "POST", f"{base}/{two}/release", json={})
    call("release bad id", "POST", f"{base}/x/release", json={"reason": "r"})
    call("release missing", "POST", f"{base}/{core.new_id()}/release", json={"reason": "r"})
    call("release foreign", "POST", f"{base}/{two}/release", clinic=other, json={"reason": "r"})
    call("release", "POST", f"{base}/{two}/release", json={"reason": " did not come "})
    call("release again", "POST", f"{base}/{two}/release", json={"reason": "r"})
    call("release collected", "POST", f"{base}/{collected}/release", json={"reason": "r"})
    call("release paid", "POST", f"{base}/{one}/release", json={"reason": "r"})
    call("list after", "GET", base)
    call.rows(engine, "links", 'SELECT status, "updatedBy" IS NOT NULL AS touched'
                               ' FROM pharmacy_payment_links WHERE "tenantId" = :t')

    notes = "/credit-notes"
    call("notes", "GET", notes)
    call("notes sale", "GET", f"{notes}?saleId={sold}&dateFrom=2025-05-11&dateTo=2025-05-30")
    call("notes branch", "GET", f"{notes}?branchId={clinic['branch']}")
    call("notes foreign", "GET", notes, clinic=other)
    call("notes bad", "GET", f"{notes}?saleId=1&branchId=2&dateFrom=x&zz=1")
    call("notes reader", "GET", notes, who="reader")
    call.journal(engine)
    return call.log


@pytest.fixture(scope="module")
def app():
    return core.app_fixture()


@pytest.fixture(scope="module")
def ours(app):
    return core.results_of(run, app)


def test_works(ours):
    for step in ("list", "paid", "release", "release paid", "list after", "notes", "notes sale"):
        assert ours[step][0] in (200, 201), (step, ours[step])
    assert len(ours["notes"][1]["data"]) == 3


def test_matches_nestjs(app, ours):
    core.compare(run, app, ours)
