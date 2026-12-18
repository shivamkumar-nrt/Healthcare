"""Import template xlsx parts and import row database errors, against NestJS. Setup: see test_tax_rates.py."""

import base64
import io
import os
import re
import zipfile

import httpx
import pytest
from fastapi.testclient import TestClient

from tests.harness import Recorder, director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

GRANTS = ("read", "create", "update", "delete", "import")
needs_nest = pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
ROUTES = ("/api/v1/departments", "/api/v1/branches")


def _parts(encoded: str) -> dict:
    with zipfile.ZipFile(io.BytesIO(base64.b64decode(encoded))) as z:
        return {n: z.read(n).decode() for n in z.namelist()}


def _volatile(name: str, xml: str) -> str:
    return re.sub(r"<dcterms:(created|modified)[^>]*>[^<]*</dcterms:\1>", "", xml)  # NestJS writes none


def _template(client, engine, route):
    clinic = director_clinic(engine, route.rsplit("/", 1)[1], GRANTS)
    call = Recorder(client, route, clinic)
    call("t", "GET", "/import-template?format=xlsx")
    return call.log[0][2]["data"]


@needs_nest
@pytest.mark.parametrize("route", ROUTES)
def test_xlsx_template_parts_match_nestjs(app, route):  # noqa: F811
    mine = _template(TestClient(app, raise_server_exceptions=False), app.state.engine, route)
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = _template(client, app.state.engine, route)
    assert mine["fileName"] == theirs["fileName"]
    a, b = _parts(theirs["base64"]), _parts(mine["base64"])
    assert sorted(a) == sorted(b)
    for name in a:
        assert _volatile(name, a[name]) == _volatile(name, b[name]), name


PROBE = """
CREATE TYPE probe_kind AS ENUM ('fine');
ALTER TABLE departments ADD COLUMN probe_nn text NOT NULL DEFAULT 'x',
    ADD COLUMN probe_fk uuid REFERENCES tenants(id), ADD COLUMN probe_chk integer,
    ADD COLUMN probe_kind probe_kind, ADD COLUMN probe_u text,
    ADD CONSTRAINT probe_chk_positive CHECK (probe_chk IS NULL OR probe_chk >= 0);
CREATE UNIQUE INDEX probe_u_unique ON departments (probe_u);
CREATE FUNCTION probe_fault() RETURNS trigger AS $$ BEGIN
  IF NEW.floor = 'nn' THEN NEW.probe_nn := NULL;
  ELSIF NEW.floor = 'fk' THEN NEW.probe_fk := uuid_generate_v7();
  ELSIF NEW.floor = 'chk' THEN NEW.probe_chk := -1;
  ELSIF NEW.floor = 'enum' THEN NEW.probe_kind := 'wrong'::text::probe_kind;
  ELSIF NEW.floor = 'uniq' THEN NEW.probe_u := NEW."tenantId"::text;
  END IF; RETURN NEW; END $$ LANGUAGE plpgsql;
CREATE TRIGGER probe_fault BEFORE INSERT ON departments FOR EACH ROW EXECUTE FUNCTION probe_fault();
"""
UNPROBE = """
DROP TRIGGER IF EXISTS probe_fault ON departments; DROP FUNCTION IF EXISTS probe_fault();
ALTER TABLE departments DROP COLUMN IF EXISTS probe_nn, DROP COLUMN IF EXISTS probe_fk,
    DROP COLUMN IF EXISTS probe_chk, DROP COLUMN IF EXISTS probe_kind, DROP COLUMN IF EXISTS probe_u;
DROP TYPE IF EXISTS probe_kind;
"""
CSV = (b"name,code,type,floor\nA1,,Clinical,ok\nA2,,Clinical,nn\nA3,,Clinical,fk\nA4,,Clinical,chk\n"
       b"A5,,Clinical,enum\nA6,,Clinical,uniq\nA7,,Clinical,uniq\n")


def _import(client, engine):
    clinic = director_clinic(engine, "departments", GRANTS)
    call = Recorder(client, "/api/v1/departments", clinic)
    call("import", "POST", "/import", files={"file": ("d.csv", CSV)})
    return call.log[0][2]["data"]


@needs_nest
def test_database_error_messages_match_nestjs(app):  # noqa: F811
    engine = app.state.engine
    with engine.begin() as c:
        c.exec_driver_sql(UNPROBE)
        c.exec_driver_sql(PROBE)
    try:
        mine = _import(TestClient(app, raise_server_exceptions=False), engine)
        with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
            theirs = _import(client, engine)
    finally:
        with engine.begin() as c:
            c.exec_driver_sql(UNPROBE)
    assert theirs["failureCount"] == 5, theirs
    assert theirs["rowErrors"] == mine["rowErrors"], (theirs["rowErrors"], mine["rowErrors"])
