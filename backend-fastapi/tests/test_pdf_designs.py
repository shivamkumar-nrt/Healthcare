"""Every consultation print design (and the prescription / lab sheets) with long content, rendered
by both servers; run with `-p tests.pdf_capture` and compare with tests/pdf_compare.py."""

import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.pharmacy_support import medicine
from tests.test_appointment_writes import MONDAY, Run
from tests.test_tax_rates import app, pytestmark  # noqa: F401

LONG = ("Persistent erythematous papules over both cheeks with intermittent burning, worse after sun "
        "exposure and spicy food; no response to over-the-counter creams used for three weeks. ")


def run(client, engine):
    r = Run(client, engine)
    ids, t = r.ids, r.ids["tenant"]
    gel = medicine(engine, t, "Clobetasol Gel", f"G{uuid.uuid4().hex[:5]}", dosageForm="Gel",
                   strength="0.05%")

    def call(method, path, who="director", **kw):
        return client.request(method, "/api/v1/appointments" + path,
                              headers=scenario.headers(r.clinic, who), **kw)

    def book(start, extra=None):
        body = call("POST", "", json={
            "patientId": ids["patient"], "doctorId": ids["asha"], "departmentId": ids["dept"],
            "branchId": ids["branch"], "appointmentDate": MONDAY, "startTime": start,
            "reason": LONG[:120], **(extra or {})}).json()
        return body["data"]["id"]

    items = [{"medication": f"Medicine number {n} extended long name tablets",
              "dosage": f"{n * 5} mg", "frequency": "Twice daily after food",
              "duration": f"{n} days", "quantity": f"{n} strips", "instructions": LONG,
              "route": "Oral", "type": "Tablet", "refillCount": 1, "refillValidUntil": "2027-12-31"}
             for n in range(1, 4)]
    items.append({"medication": "Linked", "medicineId": str(gel), "route": "Topical"})
    long_body = {
        "diagnosis": ["Acne vulgaris grade II " + LONG[:60], "Rosacea", "Seborrheic dermatitis"],
        "additionalNotes": LONG * 3, "items": items, "dietInclude": ["Water", "Greens"],
        "dietAvoid": ["Oily food", "Sugar"], "dietNotes": LONG,
        "exercises": [{"activity": "Walk", "detail": "30 min daily"}],
        "followUpDate": "2027-03-02", "followUpTime": "10:00", "followUpTests": ["CBC", "LFT"],
        "followUpMonitoring": ["BP"], "advice": LONG * 2, "generalInstructions": LONG,
        "precautions": ["Sun", "Dust"], "redFlags": ["Swelling", "Fever"], "entryMode": "manual"}
    small = book("09:00")
    big = book("09:30")
    bare = book("10:00")
    call("PUT", f"/{big}/prescription", json=long_body)
    huge = book("10:30")
    many = [{**items[n % 3], "medication": f"Medicine {n} " + LONG[:50 + n * 3]} for n in range(70)]
    resp = call("PUT", f"/{huge}/prescription", json={**long_body, "followUpTime": "11:00", "items": many,
                                               "additionalNotes": LONG * 14, "advice": LONG * 14})
    assert resp.status_code == 200, resp.text[:800]
    for name in ("classic", "minimal", "rx-pad", "bold"):
        call("GET", f"/{huge}/summary/pdf?template={name}")
    call("PUT", f"/{small}/prescription", json={"items": items[:1], "diagnosis": ["Acne"]})
    for name in ("classic", "minimal", "rx-pad", "bold"):
        for label, appointment in (("small", small), ("big", big), ("bare", bare)):
            call("GET", f"/{appointment}/summary/pdf?template={name}")
    for appointment in (small, big):
        call("GET", f"/{appointment}/prescription/pdf")
        call("GET", f"/{appointment}/lab-orders/pdf")
    with engine.begin() as c:
        c.execute(__import__("sqlalchemy").text(
            'INSERT INTO consultation_layout_settings ("tenantId", "printTemplate") VALUES (:t,'
            " 'rx-pad')"), {"t": t})
    call("GET", f"/{big}/summary/pdf")
    call("GET", f"/{big}/prescription/pdf")


@pytest.fixture(scope="module")
def ours(app):
    run(TestClient(app, raise_server_exceptions=False), app.state.engine)


def test_renders(ours):
    assert True


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_matches_nestjs(app, ours):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        run(client, app.state.engine)
