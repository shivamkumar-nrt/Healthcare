"""Extra lab-report PDF scenarios (logo + watermark, many rows over several pages) against NestJS.
Run with `-p tests.pdf_capture` and compare with tests/pdf_compare.py."""

import base64
import os

import httpx
import pytest
from fastapi.testclient import TestClient

from tests.test_lab import LabWorld, Lab, PNG, _test_body, add
from tests.test_tax_rates import app, pytestmark  # noqa: F401


def run(client, engine):
    w = LabWorld(engine)
    call = Lab(client, w)
    asha = w.patient("Asha Patient", phone="9876500001", dateOfBirth="1990-01-01")
    call("settings", "PUT", "/report-settings", json={
        "reportColor": "#2a9d8f", "labName": "City Lab", "labEmail": "lab@example.test",
        "labPhone": "+91 98765 00000", "showWatermark": True,
        "logoUrl": "data:image/png;base64," + base64.b64encode(PNG).decode()})
    params = [{"name": f"Param {i}", "unit": "u", "refRangeMale": "1-5", "refRangeFemale": ""}
              for i in range(55)]
    tests = []
    for n in range(2):
        body = _test_body(f"Big Panel {n}", shortName=f"BP{n}")
        body["parameters"] = params
        tests.append(call(f"test {n}", "POST", "/tests", json=body)["data"]["id"])
    order = call("order", "POST", "/orders", json={
        "patientId": asha, "doctorId": w.doctor, "tests": [{"testId": t} for t in tests]})["data"]["id"]
    call("collect", "PATCH", f"/orders/{order}/status", json={"status": "Sample Collected"})
    call("results", "PUT", f"/results/{order}", json={"labObservations": "all fine " * 30, "tests": [
        {"testId": t, "results": [{"paramName": p["name"], "value": str(i % 9 + 1)}
                                  for i, p in enumerate(params)]} for t in tests]})
    call("verify", "PATCH", f"/results/{order}/verify")
    call("pdf", "GET", f"/orders/{order}/report/pdf")
    return call.log


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_lab_pdf_scenarios_run_on_both(app):
    ours = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as nest:
        theirs = run(nest, app.state.engine)
    print([(s, c, str(b)[:150]) for s, c, b in ours if c >= 400])
    assert [s for s, c, _ in ours if c >= 400] == [s for s, c, _ in theirs if c >= 400]
