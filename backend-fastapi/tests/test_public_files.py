"""GET /public/*, alone and against NestJS (@fastify/static). Setup: see test_tax_rates.py.

The same files, with the same modification time, go under both working directories
(NEST_CWD for NestJS); the one difference kept on purpose is checked on its own."""

import os
import shutil
import uuid
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from tests.test_tax_rates import app, pytestmark  # noqa: F401

STAMP = 1_790_000_000
FILES = {"a.txt": b"hello world 0123456789", "b.svg": b'<svg xmlns="http://www.w3.org/2000/svg"/>',
         "c.html": b"<html>x</html>", "d.png": bytes(range(100)), "e.unknownext": b"1",
         "f.pdf": b"1", "g.json": b"{}", "sp ace.txt": b"abc", ".dot": b"s"}
KEPT = ("status", "accept-ranges", "cache-control", "last-modified", "etag", "content-type",
        "content-range", "content-length")


def _put(root: Path, tenant: str):
    folder = root / "public" / tenant / "uploads"
    folder.mkdir(parents=True, exist_ok=True)
    for name, data in FILES.items():
        (folder / name).write_bytes(data)
        os.utime(folder / name, (STAMP, STAMP))


@pytest.fixture()
def tenant():
    name = "pf" + uuid.uuid4().hex[:8]
    _put(Path.cwd(), name)
    nest = os.environ.get("NEST_CWD")
    if nest:
        _put(Path(nest), name)
    yield name
    shutil.rmtree(Path.cwd() / "public" / name, ignore_errors=True)
    if nest:
        shutil.rmtree(Path(nest) / "public" / name, ignore_errors=True)


def requests(t):
    base = f"/public/{t}/uploads/"
    plain = [(f"file {n}", "GET", base + n, {}) for n in
             ("a.txt", "b.svg", "c.html", "d.png", "e.unknownext", "f.pdf", "g.json", ".dot",
              "A.TXT")]
    return plain + [
        ("space", "GET", base + "sp%20ace.txt", {}),
        ("query", "GET", base + "a.txt?x=1", {}),
        ("head", "HEAD", base + "a.txt", {}),
        ("range", "GET", base + "a.txt", {"range": "bytes=0-4"}),
        ("range open", "GET", base + "a.txt", {"range": "bytes=5-"}),
        ("range suffix", "GET", base + "a.txt", {"range": "bytes=-3"}),
        ("range many", "GET", base + "a.txt", {"range": "bytes=0-1,3-4"}),
        ("range out", "GET", base + "a.txt", {"range": "bytes=100-200"}),
        ("range junk", "GET", base + "a.txt", {"range": "bytes=abc"}),
        ("etag hit", "GET", base + "a.txt",
         {"if-none-match": f'W/"16-{STAMP * 1000:x}"'}),
        ("etag miss", "GET", base + "a.txt", {"if-none-match": 'W/"1-1"'}),
        ("since hit", "GET", base + "a.txt",
         {"if-modified-since": "Fri, 21 Jul 2026 00:00:00 GMT"}),
        ("since old", "GET", base + "a.txt",
         {"if-modified-since": "Fri, 21 Jul 2020 00:00:00 GMT"}),
        ("directory", "GET", f"/public/{t}/uploads", {}),
        ("trailing slash", "GET", base, {}),
        ("root", "GET", "/public/", {}),
        ("bare", "GET", "/public", {}),
        ("missing", "GET", "/public/nope", {}),
        ("encoded slash", "GET", base + "..%2f..%2fa.txt", {}),
        ("encoded dots", "GET", f"/public/{t}/%2e%2e/uploads/a.txt", {}),
        ("post", "POST", base + "a.txt", {}),
        ("bad escape", "GET", base + "%E0%A4", {}),
    ]


def run(client, t):
    log = []
    for step, method, path, headers in requests(t):
        response = client.request(method, path, headers=headers)
        shown = {k: v for k, v in response.headers.items() if k in KEPT[1:]}
        body = response.content if response.status_code < 300 else response.text
        log.append((step, response.status_code, shown, body if method != "HEAD" else b""))
    return log


def test_public_files(app, tenant):  # noqa: F811
    client = TestClient(app, raise_server_exceptions=False)
    r = client.get(f"/public/{tenant}/uploads/a.txt")
    assert r.status_code == 200 and r.content == FILES["a.txt"]
    assert r.headers["accept-ranges"] == "bytes" and "x-content-type-options" not in r.headers
    assert client.get(f"/public/{tenant}/uploads/a.txt",
                      headers={"range": "bytes=0-4"}).content == b"hello"
    assert client.get("/public/../../etc/passwd").status_code == 404
    assert client.get("/public/%2e%2e/%2e%2e/x").status_code == 404
    for name in ("b.svg", "c.html"):
        r = client.get(f"/public/{tenant}/uploads/{name}")
        assert r.headers["x-content-type-options"] == "nosniff"
        assert r.headers["content-security-policy"] == (
            "default-src 'none'; style-src 'unsafe-inline'; sandbox")


@pytest.mark.skipif(not (os.environ.get("NEST_URL") and os.environ.get("NEST_CWD")),
                    reason="NEST_URL / NEST_CWD not set")
def test_same_responses_as_nestjs(app, tenant):  # noqa: F811
    ours = run(TestClient(app, raise_server_exceptions=False), tenant)
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, tenant)
    # The one deliberate difference: markup files carry nosniff + a sandboxing CSP, which
    # is not among the compared headers.
    wrong = [(t, o) for t, o in zip(theirs, ours) if t != o]
    assert not wrong, "\n".join(f"{t[0]}: {t[1:]}\n   vs {o[1:]}" for t, o in wrong)
