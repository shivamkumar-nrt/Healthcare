"""POST reservations/:id/payment-link, against FastAPI and the live NestJS.

No gateway keys are ever configured, so Razorpay is never called: only the checks that come
before the call, and the refusal for missing keys, are compared.
"""

import pytest

from tests import pharmacy_core as core


def hold(engine, clinic, code, **values):
    fields = dict(tenantId=clinic["tenant"], code=code, status="Held", paymentStatus="not_requested",
                  customerName="Asha", branchId=clinic["branch"],
                  expiresAt="2027-05-01 10:00:00", totalAmount=50,
                  createdAt="2025-05-01 10:00:00")
    fields.update(values)
    return core.add(engine, "pharmacy_stock_reservations", **fields)


def run(client, engine):
    clinic = core.clinic(engine, "tenant:pharmacy.billing:payment")
    other = core.clinic(engine, "tenant:pharmacy.billing:payment")
    call = core.Calls(client, clinic)
    live = hold(engine, clinic, "RSV-1")
    collected = hold(engine, clinic, "RSV-2", status="Collected")
    released = hold(engine, clinic, "RSV-3", status="Released")
    paid = hold(engine, clinic, "RSV-4", paymentStatus="paid")
    free = hold(engine, clinic, "RSV-5", totalAmount=0)
    elsewhere = hold(engine, clinic, "RSV-6", branchId=other["branch"])
    link = "/reservations/{}/payment-link"

    call("bad id", "POST", link.format("x"), json={})
    call("missing", "POST", link.format(core.new_id()), json={})
    call("foreign", "POST", link.format(live), clinic=other, json={})
    call("reader", "POST", link.format(live), who="reader", json={})
    call("collected", "POST", link.format(collected), json={})
    call("released", "POST", link.format(released), json={})
    call("paid", "POST", link.format(paid), json={})
    call("free", "POST", link.format(free), json={})
    call("other branch", "POST", link.format(elsewhere), json={})
    call("keys missing", "POST", link.format(live), json={})
    call("keys missing body", "POST", link.format(live), json={"zz": 1})
    core.sql(engine, 'UPDATE payment_gateway_settings SET "razorpayEnabled" = false'
                     ' WHERE "tenantId" = :t', t=clinic["tenant"])
    call("gateway off", "POST", link.format(live), json={})
    call.rows(engine, "reservations", 'SELECT code, status, "paymentStatus", "paymentLinkId"'
                                      ' FROM pharmacy_stock_reservations WHERE "tenantId" = :t'
                                      ' ORDER BY code')
    call.rows(engine, "links", 'SELECT count(*) FROM pharmacy_payment_links'
                               ' WHERE "tenantId" = :t')
    call.journal(engine)
    return call.log


@pytest.fixture(scope="module")
def app():
    return core.app_fixture()


@pytest.fixture(scope="module")
def ours(app):
    return core.results_of(run, app)


def test_refusals(ours):
    for step in ("bad id", "missing", "foreign", "reader", "collected", "released", "paid",
                 "free", "other branch", "keys missing", "gateway off"):
        assert ours[step][0] >= 400, (step, ours[step])
    assert "live hold" in str(ours["collected"][1])
    assert "already paid" in str(ours["paid"][1])
    assert "greater than zero" in str(ours["free"][1])
    assert "not configured" in str(ours["keys missing"][1])


def test_matches_nestjs(app, ours):
    core.compare(run, app, ours)
