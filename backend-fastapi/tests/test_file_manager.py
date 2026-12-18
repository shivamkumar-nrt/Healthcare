"""Media library. Folders and file records are compared with NestJS; uploads run on FastAPI
only, because a NestJS upload would write into the read-only backend folder."""

import io
import os
import shutil
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.harness import Recorder, differences
from tests.platform_admin import rows, scrub
from tests.tenant_grants import grant
from tests.test_tax_rates import app, pytestmark  # noqa: F401

BASE = "/api/v1/file-manager"
ACTIONS = ("create", "read", "update", "delete")


def _setup(engine):
    clinic = scenario.seed(engine, features=("administration.media",))
    grant(engine, clinic, {"asset": ACTIONS})
    return clinic


def _file(engine, clinic, folder, path, title=None, size=1000):
    with engine.begin() as c:
        return str(c.execute(text(
            'INSERT INTO file_manager_files ("tenantId", "folderId", name, "storagePath",'
            ' "mimeType", size, title) VALUES (:t, :f, :n, :p, \'image/png\', :s, :title)'
            " RETURNING id"),
            {"t": clinic["tenant"], "f": folder, "n": path.rsplit("/", 1)[-1], "p": path,
             "s": size, "title": title}).scalar_one())


def run(client, engine):
    clinic, other = _setup(engine), _setup(engine)
    record = Recorder(client, BASE, clinic)

    def call(step, method, path="", who="editor", **kwargs):
        return record(step, method, path, who=who, **kwargs)
    foreign = scenario.headers(other)
    names = {}

    def state(step):
        record.log.append((f"state {step}", 0, [
            rows(engine, names, 'SELECT name, slug, description FROM file_manager_folders'
                                ' WHERE "tenantId" = :t ORDER BY name', t=clinic["tenant"]),
            rows(engine, names, 'SELECT name, title, alt, "updatedAt" > "createdAt" AS moved'
                                ' FROM file_manager_files WHERE "tenantId" = :t ORDER BY name',
                 t=clinic["tenant"]),
            rows(engine, names, 'SELECT "storageUsedGb"::text, "apiCallsLimit" FROM'
                                ' tenant_subscription_usage_snapshots WHERE "tenantId" = :t',
                 t=clinic["tenant"]),
        ]))

    call("validation empty", "POST", "/folders", json={})
    call("validation types", "POST", "/folders",
         json={"name": 1, "parentId": "x", "description": 2, "extra": 1})
    call("validation long", "POST", "/folders", json={"name": "n" * 121, "description": "d" * 1001})
    root = call("folder", "POST", "/folders",
                json={"name": " Brand Assets! ", "description": " Logos "})["data"]["id"]
    child = call("child", "POST", "/folders", json={"name": "Sub", "parentId": root,
                                                    "description": "  "})["data"]["id"]
    empty = call("empty", "POST", "/folders", json={"name": "Empty"})["data"]["id"]
    call("duplicate", "POST", "/folders", json={"name": "brand assets!"})
    call("missing parent", "POST", "/folders", json={"name": "x", "parentId": str(uuid.uuid4())})
    call("foreign parent", "POST", "/folders", json={"name": "x", "parentId": root}, who=foreign)
    state("folders")
    nested = _file(engine, clinic, child, "/public/uploads/brand-assets/sub/gone.png", size=5000)
    top = _file(engine, clinic, None, "/public/uploads/top.png", title="Top", size=2048)
    _file(engine, clinic, None, "/private/staff/secret.pdf")
    call("list root", "GET", "/items")
    call("list folder", "GET", f"/items?folderId={root}")
    call("list all", "GET", "/items?includeAll=true")
    call("list all in folder", "GET", f"/items?folderId={child}&includeAll=true")
    call("list not all", "GET", "/items?includeAll=yes")
    call("list bad", "GET", "/items?folderId=abc&zzz=1")
    call("list missing", "GET", f"/items?folderId={uuid.uuid4()}")
    call("list foreign", "GET", f"/items?folderId={root}", who=foreign)
    call("get", "GET", f"/files/{top}")
    call("get foreign", "GET", f"/files/{top}", who=foreign)
    call("get missing", "GET", f"/files/{uuid.uuid4()}")
    call("get bad id", "GET", "/files/abc")
    call("meta", "PATCH", f"/files/{top}/meta",
         json={"title": " New ", "alt": "Alt", "caption": " ", "description": "D"})
    call("meta same", "PATCH", f"/files/{top}/meta", json={})
    call("meta invalid", "PATCH", f"/files/{top}/meta",
         json={"title": 1, "alt": "a" * 1001, "name": "x"})
    call("meta null", "PATCH", f"/files/{top}/meta", json={"title": None})
    call("meta foreign", "PATCH", f"/files/{top}/meta", json={}, who=foreign)
    state("meta")
    call("delete folder foreign", "DELETE", f"/folders/{root}", who=foreign)
    call("delete folder missing", "DELETE", f"/folders/{uuid.uuid4()}")
    call("delete folder cleans orphans", "DELETE", f"/folders/{root}")
    state("after folder delete")
    call("orphan gone", "GET", f"/files/{nested}")
    call("delete empty", "DELETE", f"/folders/{empty}")
    call("delete file foreign", "DELETE", f"/files/{top}", who=foreign)
    call("delete file", "DELETE", f"/files/{top}")
    call("delete file again", "DELETE", f"/files/{top}")
    state("after delete")
    call("upload not multipart", "POST", "/files/upload", json={})
    call("upload no file", "POST", "/files/upload", files={"folderId": (None, "x")})
    call("upload executable", "POST", "/files/upload", files={"file": ("a.exe", b"x", "image/png")})
    call("upload bad mime", "POST", "/files/upload", files={"file": ("a.png", b"x", "text/html")})
    call("upload missing folder", "POST", "/files/upload",
         data={"folderId": str(uuid.uuid4())}, files={"file": ("a.png", b"x", "image/png")})
    call("upload bad cms type", "POST", "/files/upload",
         data={"purpose": "cms"}, files={"file": ("a.pdf", b"x", "application/pdf")})
    call("upload bad cms image", "POST", "/files/upload",
         data={"purpose": "cms"}, files={"file": ("a.png", b"junk", "image/png")})
    for step, method, path in (("list", "GET", "/items"), ("folder", "POST", "/folders"),
                               ("delete", "DELETE", f"/files/{uuid.uuid4()}")):
        call(f"forbidden {step}", method, path, who="nobody",
             **({"json": {"name": "x"}} if method == "POST" else {}))
    return [(s, code, scrub(body, names)) for s, code, body in record.log]


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_file_manager(results):
    for step in ("list root", "list folder", "list all", "get", "meta",
                 "delete folder cleans orphans", "delete empty", "delete file"):
        assert results[step][0] == 200, (step, results[step])
    assert results["folder"][0] == 201
    assert len(results["list all"][1]["data"]["files"]) == 2
    assert results["get foreign"][0] == 404 and results["forbidden list"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report


def test_upload_and_delete(app, tmp_path, monkeypatch):  # noqa: F811
    monkeypatch.chdir(tmp_path)
    client = TestClient(app, raise_server_exceptions=False)
    clinic = _setup(app.state.engine)
    headers = scenario.headers(clinic)
    folder = client.post(f"{BASE}/folders", json={"name": "Docs"}, headers=headers).json()["data"]

    def send(name, content, **data):
        return client.post(f"{BASE}/files/upload", headers=headers, data=data,
                           files={"file": (name, io.BytesIO(content), "image/png")})

    png = b"\x89PNG\r\n\x1a\n" + b"0" * 32
    first = send("logo.png", png, folderId=folder["id"])
    assert first.status_code == 201, first.text
    stored = first.json()["data"]
    assert stored["url"].startswith("/public/uploads/docs/") and stored["size"] == len(png)
    on_disk = tmp_path / "public" / clinic["tenant"] / stored["url"].removeprefix("/public/")
    assert on_disk.read_bytes() == png
    again = send("copy.png", png, folderId=folder["id"])
    assert again.status_code == 409, again.text
    assert again.json()["message"] == '"copy.png" already exists in this folder.'
    assert send("big.png", b"0" * (10 * 1024 * 1024 + 1)).status_code == 500
    assert send("site.png", png, purpose="cms").status_code in (201, 400)
    full = client.delete(f"{BASE}/folders/{folder['id']}", headers=headers)
    assert full.status_code == 400 and full.json()["message"] == "Folder is not empty"
    assert client.delete(f"{BASE}/files/{stored['id']}", headers=headers).status_code == 200
    assert not on_disk.exists()
    shutil.rmtree(tmp_path / "public", ignore_errors=True)
