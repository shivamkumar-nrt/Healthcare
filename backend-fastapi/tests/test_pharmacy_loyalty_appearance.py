"""Loyalty points and the pharmacy app's appearance, alone and against NestJS."""

import uuid

import pytest
from sqlalchemy import text

from tests.pharmacy_support import Recorder, clinic, insert
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import assert_same_as_nest, both


def run(client, engine):
    found = clinic(engine)
    t = found["tenant"]
    patient = insert(engine, "patients", fullName="Asha Rao")
    insert(engine, "patient_tenant_links", tenantId=t, patientId=patient)
    stranger_patient = insert(engine, "patients", fullName="Other")
    call = Recorder(client, "/api/v1/pharmacy", found)
    missing = str(uuid.uuid4())
    L, A = f"/loyalty/{patient}", "/appearance"

    call("statement fresh", "GET", L)
    call("statement bad id", "GET", "/loyalty/abc")
    call("statement missing", "GET", f"/loyalty/{missing}")
    call("redeem off", "POST", L + "/redeem", json={"points": 1})
    with engine.begin() as c:
        c.execute(text('UPDATE pharmacy_pos_settings SET "loyaltyEnabled" = true,'
                       ' "loyaltyPointValue" = 0.5, "loyaltyMinRedeemPoints" = 10'
                       ' WHERE "tenantId" = :t'), {"t": t})
    insert(engine, "pharmacy_loyalty_entries", tenantId=t, patientId=patient, kind="earn",
           points=100, reference="PSL-1")
    insert(engine, "patient_wallet_entries", tenantId=t, patientId=patient, amount=20,
           source="deposit", runningBalance=20)
    call("redeem empty", "POST", L + "/redeem", json={})
    call("redeem types", "POST", L + "/redeem", json={"points": "1.5", "zz": 1})
    call("redeem zero", "POST", L + "/redeem", json={"points": 0})
    call("redeem bad both", "POST", "/loyalty/abc/redeem", json={"points": 0})
    call("redeem unlinked", "POST", f"/loyalty/{stranger_patient}/redeem", json={"points": 10})
    call("redeem too many", "POST", L + "/redeem", json={"points": 101})
    call("redeem too few", "POST", L + "/redeem", json={"points": 5})
    call("redeem", "POST", L + "/redeem", json={"points": "25"})
    call("statement", "GET", L)

    call("public none", "GET", A + "/public", who={})
    slug = {"x-tenant-subdomain": f"ap{uuid.uuid4().hex[:8]}"}
    with engine.begin() as c:
        c.execute(text("UPDATE tenants SET slug = :s WHERE id = :t"),
                  {"s": slug["x-tenant-subdomain"], "t": t})
    head = {**__import__("tests.scenario", fromlist=["x"]).headers(found, "director"), **slug}
    call("public default", "GET", A + "/public", who=slug)
    call("update faults", "PATCH", A, who=head, json={
        "colors": {"primary": "red", "zz": 1}, "typography": {
            "fontFamily": "x", "baseFontSize": 30, "headingWeight": 450, "bodyWeight": "400",
            "radius": -1, "density": 1}, "zz": 1})
    call("update not objects", "PATCH", A, who=head, json={"colors": 1, "typography": "x"})
    call("update empty", "PATCH", A, who=head, json={})
    call("update", "PATCH", A, who=head, json={
        "colors": {"primary": "#AABBCC", "text": "#000000"},
        "typography": {"baseFontSize": 14.25, "headingWeight": 700, "radius": 8,
                       "fontFamily": "inter", "density": "compact"}})
    call("update one colour", "PATCH", A, who=head, json={"colors": {"accent": "#111111"}})
    call("update nulls", "PATCH", A, who=head,
         json={"colors": None, "typography": {"radius": None}})
    call("public", "GET", A + "/public", who=slug)
    call("no permission loyalty", "GET", L, who="nobody")
    call("no permission redeem", "POST", L + "/redeem", json={}, who="nobody")
    call("no permission appearance", "PATCH", A, json={}, who="nobody")
    other = Recorder(client, "/api/v1/pharmacy", clinic(engine), names=call.names)
    other("foreign statement", "GET", L)
    other("foreign redeem", "POST", L + "/redeem", json={"points": 10})
    call.raw += other.raw
    with engine.connect() as c:
        for step, sql in (
            ("wallet", 'SELECT amount::float8, source, note, "runningBalance"::float8 FROM'
                       ' patient_wallet_entries WHERE "tenantId" = :t ORDER BY "createdAt"'),
            ("points", 'SELECT kind, points, left(reference, 8), "actorUserId" IS NOT NULL FROM'
                       ' pharmacy_loyalty_entries WHERE "tenantId" = :t ORDER BY "createdAt"'),
            ("journal", 'SELECT action::text, "entityType", "oldData", "newData" FROM'
                        ' activity_logs WHERE "tenantId" = :t ORDER BY "createdAt", action')):
            call.note(step, [list(r) for r in c.execute(text(sql), {"t": t}).all()])
    log = call.log
    return [(s, st, _mask(b)) for s, st, b in log]


def _mask(value):
    """The advance reference carries part of a fresh id."""
    if isinstance(value, dict):
        return {k: _mask(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_mask(v) for v in value]
    if isinstance(value, str) and value.startswith("Advance "):
        return "Advance <ref>"
    return value


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_loyalty_and_appearance(results):
    for step in ("statement", "public", "update"):
        assert results[step][0] == 200, (step, results[step])
    assert results["redeem"][0] == 201, results["redeem"]
    assert results["public"][1]["data"]["colors"]["accent"] == "#111111"


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)
