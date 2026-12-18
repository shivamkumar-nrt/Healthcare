"""AI quick search, against NestJS up to the provider call, which is never made: the provider
is switched off and its key blank. The lookups run against a stand-in for the model."""

import json
import os
import uuid
from datetime import UTC, datetime

import httpx
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.modules.ipd_ai.service import ipd_ai_providers_service as providers
from tests import scenario
from tests.harness import differences, director_clinic
from tests.test_reports import providers_off  # noqa: F401  (fixture)
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

URL = "/api/v1/ai-search"


def run(client, clinic, other):
    log = []

    def call(step, body, who=None):
        headers = scenario.headers(clinic, "director") if who is None else who
        response = client.post(URL, headers=headers, json=body)
        log.append((step, response.status_code, response.json()))

    for label, body in {"empty": {}, "number": {"query": 5}, "short": {"query": "a"},
                        "long": {"query": "q" * 501}, "extra": {"query": "hi", "x": 1},
                        "blank": {"query": "   "},
                        "unconfigured": {"query": "aaj kitne appointments hain"}}.items():
        call(label, body)
    call("no permission needed", {"query": "  "}, scenario.headers(clinic, "nobody"))
    call("other subdomain", {"query": "hi"},
         scenario.headers(clinic, "director", subdomain=other["slug"]))
    call("no token", {"query": "hi"}, {})
    return log


def test_ai_search(app, providers_off, monkeypatch):
    def refuse(*args):
        raise AssertionError("an AI provider was called")

    monkeypatch.setattr(providers, "post", refuse)
    engine = app.state.engine
    clinic, other = (director_clinic(engine, "opd.appointment", ("booking",)) for _ in range(2))
    ours = {s: (status, body) for s, status, body in
            run(TestClient(app, raise_server_exceptions=False), clinic, other)}
    assert ours["blank"][0] == 201 and ours["unconfigured"][0] == 503, ours
    if os.environ.get("NEST_URL"):
        with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as nest:
            found = differences(run(nest, clinic, other), ours)
        assert not found, found


def test_lookups(app, monkeypatch):
    """Each intent reads this clinic only, through the screens' own queries."""
    engine = app.state.engine
    plan = ("administration.settings",)
    clinic, other = (director_clinic(engine, "opd.appointment", ("booking",), plan) for _ in range(2))
    today = datetime.now(UTC).date().isoformat()
    tag = uuid.uuid4().hex[:6]
    with engine.begin() as c:
        for one_clinic, name in ((clinic, "Meera"), (other, "Meena")):
            t = one_clinic["tenant"]
            dept = scenario._one(c, 'INSERT INTO departments (name, "tenantId") VALUES (\'D\', :t)', t=t)
            patient = scenario._one(c, 'INSERT INTO patients ("fullName", "patientNumber") VALUES'
                                       " (:n, :no)", n=name, no=f"{tag}{name}")
            c.execute(text('INSERT INTO patient_tenant_links ("patientId", "tenantId") VALUES (:p, :t)'),
                      {"p": patient, "t": t})
            c.execute(text(
                'INSERT INTO appointments ("tenantId", "patientId", "doctorId", "departmentId",'
                ' "branchId", "appointmentDate", "startTime", "endTime", status) VALUES (:t, :p, :d,'
                " :dp, :b, :day, '09:00', '09:15', 'confirmed')"),
                {"t": t, "p": patient, "d": one_clinic["users"]["director"], "dp": dept,
                 "b": one_clinic["branch"], "day": today})
    client = TestClient(app)
    head = scenario.headers(clinic, "director")
    real = providers.config
    monkeypatch.setattr(providers, "config", lambda conn: {**real(conn), "anthropicKey": "stand-in"})

    for intent, given, count in (
            ("appointments_lookup", {"dateFrom": today}, "count"),
            ("queue_status", {}, "waiting"),
            ("patients_lookup", {"search": "Mee"}, "count"),
            ("billing_summary", {}, None),
            ("appointments_lookup", {"dateFrom": "kal"}, "error")):
        sent = []

        def answer(url, headers, body):
            sent.append(body)
            block = ({"type": "tool_use", "id": "u1", "name": intent, "input": given}
                     if len(sent) == 1 else {"type": "text", "text": " One. "})
            return json.dumps({"content": [block]})

        monkeypatch.setattr(providers, "post", answer)
        response = client.post(URL, headers=head, json={"query": "question"})
        assert response.status_code == 201, (intent, response.text)
        data = response.json()["data"]
        assert data["answer"] == "One." and data["intent"] == intent, data
        summary = json.loads(sent[1]["messages"][2]["content"][0]["content"])
        assert "Meena" not in json.dumps([data, summary]), intent
        if count == "error":
            assert summary == {"error": "no date range resolved"} and data["results"] == []
        elif count:
            assert summary[count] == 1 and len(data["results"]) == 1, (intent, summary)

    def limited(url, headers, body):
        raise providers.HttpFailure(429, "")

    monkeypatch.setattr(providers, "post", limited)
    response = client.post(URL, headers=head, json={"query": "question"})
    assert response.status_code == 503 and "rate limited" in response.json()["message"]
