"""Diagnosis grading, alone and against NestJS. Setup: see test_tax_rates.py."""

import uuid

import pytest

from tests.harness import director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import Rec, assert_same_as_nest, both, member, one, run_sql

PLAN = ("opd.consultation.emr", "opd.consultation.view")
SLUGS = ("tenant:opd.consultation:emr", "tenant:opd.consultation:view")


def _appointment(engine, clinic):
    t, branch = clinic["tenant"], clinic["branch"]
    patient = one(engine, 'INSERT INTO patients ("fullName") VALUES (\'Pat\')')
    department = one(engine, 'INSERT INTO departments ("tenantId", name, code) VALUES'
                             " (:t, 'Derm', :c)", t=t, c=uuid.uuid4().hex[:8])
    doctor = member(engine, clinic, "doc", "Doctor", branch, SLUGS)
    return one(engine, 'INSERT INTO appointments ("tenantId", "patientId", "doctorId",'
                       ' "departmentId", "branchId", "appointmentDate", "startTime", "endTime")'
                       " VALUES (:t, :p, :d, :dep, :b, '2026-05-06', '10:00', '10:15')",
               t=t, p=patient, d=doctor, dep=department, b=branch)


def run(client, engine):
    clinic = director_clinic(engine, "branches", ("read",), PLAN)
    other = director_clinic(engine, "branches", ("read",), PLAN)
    appointment = _appointment(engine, clinic)
    member(engine, other, "doc", "Doctor", other["branch"], SLUGS)
    member(engine, clinic, "viewer", "Nurse", clinic["branch"], SLUGS[1:])
    t = clinic["tenant"]
    tag = uuid.uuid4().hex[:8]
    run_sql(engine, 'INSERT INTO tenant_diagnosis_master ("tenantId", code, description,'
                    ' category, "severeByDefinition") VALUES (:t, :code, :d, :c, true)',
            t=t, code=tag, d=f"Melanoma {tag}", c="Malignant/Premalignant")

    call = Rec(client, "/api/v1", clinic, names={t: "<tenant>", tag: "<code>",
                                                 f"Melanoma {tag}": "<melanoma>"})
    call("categories", "GET", "/medical-masters/grading-categories", who="doc")
    for label, path in (("template", "Acne%20%26%20Related"), ("slash", "Autoimmune%2FCTD"),
                        ("unknown", "Nope"), ("two segments", "a/b")):
        call(f"template {label}", "GET", f"/medical-masters/grading-templates/{path}", who="doc")
    call("template no permission", "GET", "/medical-masters/grading-templates/Nope",
         who="nobody")

    url = f"/appointments/{appointment}/diagnosis-gradings"
    call("list empty", "GET", url, who="viewer")
    score = {"kind": "lesion", "field": "Plaques/Papules", "value": 5}
    for label, body in {
        "empty": {}, "not list": {"diagnoses": "x", "y": 1},
        "bad entry": {"diagnoses": [{}, {"diagnosisDescription": "", "diagnosisCode": 5,
                                         "category": "c" * 81, "severeByDefinition": "no",
                                         "scores": [{}, {"kind": "x", "field": "",
                                                         "value": 11, "z": 1}]}]},
        "bad scores": {"diagnoses": [{"diagnosisDescription": "d" * 256, "scores": 3}]},
    }.items():
        call(f"save {label}", "PUT", url, json=body, who="doc")
    fields = [
        score, {"kind": "lesion", "field": "Comedones", "value": 9},
        {"kind": "lesion", "field": "Koebner phenomenon", "value": 1},
        {"kind": "location", "field": "Extensor elbows/knees", "value": 4},
        {"kind": "location", "field": "Scalp", "value": 0},
        {"kind": "associated", "field": "Auspitz sign / pinpoint bleeding", "value": 2},
        {"kind": "associated", "field": "Itch", "value": 10},
    ]
    call("save", "PUT", url, who="doc", json={"diagnoses": [
        {"diagnosisDescription": " Psoriasis ", "scores": fields},
        {"diagnosisDescription": f"MELANOMA {tag}".title(), "diagnosisCode": tag, "scores": []},
        {"diagnosisDescription": f"melanoma {tag}", "severeByDefinition": False,
         "category": None, "scores": [{**score, "value": 0}]},
        {"diagnosisDescription": "   ", "scores": [score]},
    ]})
    call("list", "GET", url, who="viewer")
    call("save replace", "PUT", url, who="doc", json={"diagnoses": [
        {"diagnosisDescription": "Acne", "category": "Acne & Related", "scores": [score]}]})
    call("list after", "GET", url, who="doc")
    call("save viewer", "PUT", url, json={"diagnoses": []}, who="viewer")
    call("save bad id", "PUT", "/appointments/abc/diagnosis-gradings",
         json={"diagnoses": 1}, who="doc")
    call("list bad id", "GET", "/appointments/abc/diagnosis-gradings", who="doc")
    call("list missing", "GET", f"/appointments/{uuid.uuid4()}/diagnosis-gradings", who="doc")
    call("list no permission", "GET", url, who="nobody")

    stranger = Rec(client, "/api/v1", other)
    stranger("foreign list", "GET", url, who="doc")
    stranger("foreign save", "PUT", url, json={"diagnoses": []}, who="doc")
    call.log += stranger.log
    call("save clear", "PUT", url, json={"diagnoses": []}, who="doc")
    call.rows(engine, "rows", "SELECT count(*) FROM appointment_diagnosis_gradings"
                              ' WHERE "tenantId" = :t', t=t)
    return [(step, status, _untag(body, tag)) for step, status, body in call.log]


def _untag(value, tag):
    """The catalogue entry's name carries a tag that differs per run."""
    if isinstance(value, dict):
        return {k: _untag(v, tag) for k, v in value.items()}
    if isinstance(value, list):
        return [_untag(v, tag) for v in value]
    if isinstance(value, str):
        return value.replace(tag, "<tag>").replace(tag.title(), "<tag>")
    return value


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_diagnosis_grading(results):
    for step in ("categories", "template template", "template slash", "list", "save"):
        assert results[step][0] == 200, (step, results[step])
    assert results["template slash"][1]["data"]["fields"]
    assert results["foreign list"][0] == 404 and results["list no permission"][0] == 403


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)
