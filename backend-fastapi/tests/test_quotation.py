"""Quotations, alone and against NestJS. Setup: see test_tax_rates.py."""

import datetime as dt
import re
import uuid

import pytest

from tests.harness import director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import Rec, assert_same_as_nest, both, member, one, run_sql

PLAN = ("clinical.emr.treatment-plan", "opd.consultation.emr", "clinical.procedures.update")
SLUGS = ("tenant:clinical.emr:treatment-plan", "tenant:opd.consultation:emr",
         "tenant:procedure.packages:create")


def run(client, engine):
    clinic = director_clinic(engine, "branches", ("read",), PLAN)
    other = director_clinic(engine, "branches", ("read",), PLAN)
    t, branch = clinic["tenant"], clinic["branch"]
    doc = member(engine, clinic, "doc", "Doctor", branch, SLUGS, first="Dan", last="Doc")
    staff = member(engine, clinic, "staff", "Counsellor", branch, SLUGS[:1])
    member(engine, other, "doc", "Doctor", other["branch"], SLUGS)
    patient = one(engine, 'INSERT INTO patients ("fullName") VALUES (\' Asha Rao \')')
    run_sql(engine, 'INSERT INTO patient_tenant_links ("tenantId", "patientId") VALUES (:t, :p)',
            t=t, p=patient)

    call = Rec(client, "/api/v1/quotations", clinic,
               names={t: "<tenant>", patient: "<patient>", doc: "<doc>", staff: "<staff>"})
    item = {"procedureName": "Laser", "category": "Skin", "sittings": 3, "costPerSitting": 500000.5,
            "discountType": "percent", "discountValue": 10, "gstPercent": 18, "gapDays": 28,
            "procedureId": str(uuid.uuid4()), "discountReason": "loyal"}
    plain = {"procedureName": "Peel", "category": "Skin", "sittings": 1, "costPerSitting": 100.005,
             "discountType": "fixed", "discountValue": 5000, "gstPercent": 0}
    base = {"patientId": patient, "items": [item, plain]}
    for label, body in {
        "empty": {}, "types": {"patientId": "x", "consultationAppointmentId": 1,
                               "suggestedByDoctorId": "y", "preparedByStaffId": 2,
                               "validityPreset": "p" * 11, "validUntil": "soon", "amountPaid": -1,
                               "notes": 3, "items": "no", "extra": 1},
        "no items": {**base, "items": []}, "scalar items": {**base, "items": [1]},
        "bad item": {**base, "items": [{}, {**item, "sittings": 0.5, "gapDays": -1,
                                            "discountType": "x", "costPerSitting": "1",
                                            "procedureId": "p", "more": 1}]},
        "no patient": {**base, "patientId": str(uuid.uuid4())},
    }.items():
        call(f"create {label}", "POST", json=body, who="staff")

    def make(label, body, who="staff"):
        return call(label, "POST", json=body, who=who)["data"]["id"]

    first = make("create", {**base, "suggestedByDoctorId": doc, "preparedByStaffId": staff,
                            "amountPaid": 100.5, "notes": "n", "validityPreset": "30",
                            "validUntil": "2099-01-31T10:00:00Z",
                            "consultationAppointmentId": str(uuid.uuid4())})
    second = make("create plain", {"patientId": patient, "items": [plain]})
    lapsed = make("create lapsed", {**base, "validUntil": "2020-01-01"})
    fourth = make("create fourth", {"patientId": patient, "items": [item]})

    who = "doc"
    call("list no patient id", "GET", who=who)
    call("list bad patient id", "GET", "?patientId=abc", who=who)
    call("list unknown", "GET", f"?patientId={uuid.uuid4()}", who=who)
    call("list", "GET", f"?patientId={patient}", who=who)
    call("get", "GET", f"/{first}", who=who)
    call("get lapsed", "GET", f"/{lapsed}", who=who)
    call("get bad id", "GET", "/abc", who=who)
    call("get missing", "GET", f"/{uuid.uuid4()}", who=who)
    call("share draft", "POST", f"/{first}/share", json={"channel": "pdf"}, who=who)
    call("share lapsed", "POST", f"/{lapsed}/share", json={"channel": "pdf"}, who=who)
    call("share bad", "POST", f"/{first}/share", json={"channel": "sms", "x": 1}, who=who)
    call("share bad both", "POST", "/abc/share", json={}, who=who)
    call("accept draft", "POST", f"/{first}/accept", who=who)
    call("convert draft", "POST", f"/{first}/convert-to-package", who=who)
    call("approve lapsed", "POST", f"/{lapsed}/approve", who=who)
    call("approve bad id", "POST", "/abc/approve", who=who)
    call("approve", "POST", f"/{first}/approve", who=who)
    call("approve again", "POST", f"/{first}/approve", who=who)
    call("share", "POST", f"/{first}/share", json={"channel": "whatsapp"}, who=who)
    call("share again", "POST", f"/{first}/share", json={"channel": "email"}, who=who)
    call("accept", "POST", f"/{first}/accept", who=who)
    call("accept again", "POST", f"/{first}/accept", who=who)
    call("share accepted", "POST", f"/{first}/share", json={"channel": "print"}, who=who)
    call("convert", "POST", f"/{first}/convert-to-package", who=who)
    call("convert again", "POST", f"/{first}/convert-to-package", who=who)
    call("approve second", "POST", f"/{second}/approve", who=who)
    call("convert approved", "POST", f"/{second}/convert-to-package", who=who)
    call("approve fourth", "POST", f"/{fourth}/approve", who=who)

    for label, method, path, body in (
        ("get", "GET", f"/{first}", None), ("list", "GET", f"?patientId={patient}", None),
        ("approve", "POST", f"/{fourth}/approve", None),
        ("share", "POST", f"/{fourth}/share", {"channel": "pdf"}),
        ("accept", "POST", f"/{fourth}/accept", None),
        ("convert", "POST", f"/{fourth}/convert-to-package", None),
    ):
        stranger = Rec(client, "/api/v1/quotations", other)
        stranger(f"foreign {label}", method, path, json=body, who="doc")
        call.log += stranger.log
        call(f"no permission {label}", method, path, json=body, who="nobody")
    call("no permission create", "POST", json=base, who="nobody")

    call.rows(engine, "quotations",
              'SELECT "quotationNumber", status, "branchId" IS NULL, "approvedByDoctorId",'
              ' "approvedAt" IS NOT NULL, "validUntil", "validityPreset", subtotal, balance,'
              ' jsonb_array_length("shareLog") FROM quotations WHERE "tenantId" = :t'
              ' ORDER BY "quotationNumber"', t=t)
    call.rows(engine, "packages",
              'SELECT "packageName", "packageId" IS NULL, "sittingsPurchased", "sittingsCompleted",'
              ' "gapDays", "purchaseDate", "expiryDate", price, status FROM patient_packages'
              ' WHERE "tenantId" = :t ORDER BY "packageName", price', t=t)
    call.rows(engine, "notices",
              'SELECT "userId" = :doc, "userId" = :staff, title, message, "actionLabel",'
              ' type::text FROM notifications WHERE "tenantId" = :t ORDER BY title, message,'
              ' 1, 2', t=t, doc=doc, staff=staff)
    return [(step, status, _volatile(body)) for step, status, body in call.log]


def _volatile(value):
    """Share times differ between runs."""
    if isinstance(value, dict):
        return {k: "<at>" if k == "at" and _close(v) else _volatile(v) for k, v in value.items()}
    return [_volatile(v) for v in value] if isinstance(value, list) else value


def _close(value) -> bool:
    if not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z", str(value)):
        return False
    age = dt.datetime.now(dt.UTC) - dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
    return abs(age.total_seconds()) < 300


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_quotation(results):
    for step in ("list", "get"):
        assert results[step][0] == 200, (step, results[step])
    for step in ("create", "approve", "share", "accept", "convert", "convert approved"):
        assert results[step][0] == 201, (step, results[step])
    assert results["foreign get"][0] == 404 and results["no permission get"][0] == 403


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)
