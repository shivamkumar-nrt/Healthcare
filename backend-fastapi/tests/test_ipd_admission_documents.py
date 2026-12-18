"""Parity of the consent-document routes of an admission."""

import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import differences
from tests.ipd_util import Ipd, World, run_sql, statuses
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

PDF = b"%PDF-1.4 signed consent"
JPG = b"\xff\xd8\xff\xe0 photo"
PNG = b"\x89PNG\r\n\x1a\n scan"
EIGHT = 8 * 1024 * 1024
SECURITY = ("content-type", "content-length", "content-disposition", "x-content-type-options",
            "cache-control", "content-security-policy")


def run(client, engine) -> list:
    world = World(engine)
    world.names[world.tag] = "<tag>"
    call = Ipd(client, world)
    ward = world.ward("A", beds=4)
    north_ward = world.ward("N", branch=world.north)
    meera = world.patient("Meera")
    admission = world.admission(meera, ward["beds"][0], ward)
    other = world.admission(world.patient("Kiran"), ward["beds"][1], ward)
    away = world.admission(world.patient("Noor"), north_ward["beds"][0], north_ward,
                           branch=world.north)
    world.user("reader", "Reader", "Rita", "Read", slugs=["tenant:ipd.admission:read"])
    world.user("creator", "Creator", "", "", slugs=["tenant:ipd.admission:create"])
    world.user("nobody", "Nobody", "No", "One", slugs=["tenant:ipd.diet:order"])
    elsewhere = scenario.seed(world.engine, features=())
    path = f"/admissions/{admission}/consent-documents"
    missing = str(uuid.uuid4())

    def pdf(name="consent.pdf", data=PDF, mime="application/pdf"):
        return {"file": (name, data, mime)}

    def download(step, document, who="director", admission_id=admission):
        response = client.get(
            f"/api/v1/ipd/admissions/{admission_id}/consent-documents/{document}/file",
            headers=scenario.headers(world.clinic, who))
        if response.status_code == 200:
            seen = {k: response.headers.get(k) for k in SECURITY}
            call.log.append((step, 200, [seen, response.content.hex()]))
        else:
            call.log.append((step, response.status_code, call._clean(response.json())))

    call("empty list", "GET", path)
    call("bad id", "GET", "/admissions/abc/consent-documents")
    call("unknown admission", "GET", f"/admissions/{missing}/consent-documents")
    call("forbidden", "GET", path, who="nobody")
    call("foreign tenant", "GET", path, who=scenario.headers(world.clinic, subdomain="nowhere"))
    call("upload forbidden", "POST", path, who="reader", files=pdf())
    call("upload bad id", "POST", "/admissions/abc/consent-documents", files=pdf())
    call("upload unknown", "POST", f"/admissions/{missing}/consent-documents", files=pdf())
    call("json body", "POST", path, json={"signedBy": "Patient"})
    call("no body", "POST", path)
    call("no file", "POST", path, files={"signedBy": (None, "Patient")})
    call("empty file", "POST", path, files=pdf(data=b""))
    call("wrong type", "POST", path, files=pdf("a.txt", b"hello", "text/plain"))
    call("no part type", "POST", path, files={"file": ("a.bin", PDF, "")})
    call("wrong magic", "POST", path, files=pdf(data=JPG))
    call("over 8MB", "POST", path, files=pdf(data=PDF + b"0" * EIGHT))
    call("over 10MB", "POST", path, files=pdf(data=PDF + b"0" * (EIGHT + 3 * 1024 * 1024)))
    call("bad signer", "POST", path, data={"signedBy": "Doctor"}, files=pdf())
    call("long signer", "POST", path, data={"signedBy": "x" * 21}, files=pdf())
    call("long name", "POST", path, data={"signerName": "x" * 161}, files=pdf())
    call("bad file and signer", "POST", path, data={"signedBy": "Doctor"}, files=pdf(data=JPG))

    first = call("upload", "POST", path, files=pdf())["data"]
    second = call("upload jpg", "POST", path, who="creator",
                  data={"signedBy": " Attendant ", "signerName": " Ra\tvi "},
                  files=pdf("C:\\scans/fo|rm?.jpg", JPG, "IMAGE/JPEG"))["data"]
    third = call("upload png", "POST", path, data={"signedBy": "", "signerName": "  "},
                 files={"other": ("résumé (1)'s.png", PNG, "image/png")})["data"]
    # A field sent after the file.
    call("field after file", "POST", path, files=[
        ("file", ("x" * 130 + ".pdf", PDF, "application/pdf")),
        ("signedBy", (None, "Other")), ("signerName", (None, "Sunil"))])
    call("repeated field", "POST", path, data={"signedBy": ["Other", "Attendant"]},
         files=pdf(".."))
    call("too many", "POST", path, files=pdf())
    call("list", "GET", path)
    call("list reader", "GET", path, who="reader")
    call("other admission", "GET", f"/admissions/{other}/consent-documents")

    download("file", first["id"])
    download("file jpg", second["id"], who="reader")
    download("file png", third["id"])
    download("file forbidden", first["id"], who="nobody")
    download("file bad id", "abc")
    download("file unknown", missing)
    download("file of another admission", first["id"], admission_id=other)
    run_sql(world.engine, 'UPDATE ipd_admission_documents SET "storedFileName" = :n'
            " WHERE id = :i", n="gone.pdf", i=third["id"])
    download("file gone", third["id"])

    call("remove forbidden", "DELETE", f"{path}/{first['id']}", who="creator")
    call("remove bad id", "DELETE", f"{path}/abc")
    call("remove unknown", "DELETE", f"{path}/{missing}")
    call("remove other admission", "DELETE",
         f"/admissions/{other}/consent-documents/{first['id']}")
    call("remove", "DELETE", f"{path}/{first['id']}")
    call("remove again", "DELETE", f"{path}/{first['id']}")
    download("file removed", first["id"])
    call("list after", "GET", path)
    call("room again", "POST", path, files=pdf())

    # Another branch hides the admission.
    local = world.user("local", "Local", "Lata", "Local")
    who = {**scenario.headers(world.clinic, "local"), "x-active-branch-id": world.branch}
    call("other branch", "GET", f"/admissions/{away}/consent-documents", who=who)
    call("own branch", "GET", path, who=who)
    call.journal()
    assert elsewhere and local
    return call.log


@pytest.fixture(scope="module")
def results(app, tmp_path_factory):  # noqa: F811
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("PRIVATE_STORAGE_DIR", str(tmp_path_factory.mktemp("private")))
        yield statuses(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_admission_documents(results):
    for step in ("empty list", "list", "list after", "file", "file jpg", "file png", "remove"):
        assert results[step][0] == 200, (step, results[step])
    for step in ("upload", "upload jpg", "upload png", "field after file", "room again"):
        assert results[step][0] == 201, (step, results[step])
    assert results["too many"][0] == 409


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
