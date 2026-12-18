"""The module generator: output follows the layout rules, imports, and registers its routes.

Generates into a temp directory (added to app.modules.__path__), so the repo is never touched.
"""

import importlib
import importlib.util
import sys
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.routing import iter_route_contexts

from app import modules

SCRIPTS = Path(__file__).resolve().parent.parent / "scripts"


def _load(name):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


gen = _load("new_module")


@pytest.fixture
def generated(tmp_path):
    assert gen.main(["lab_tests", "--table", "lab_test_masters", "--modules-dir", str(tmp_path)]) == 0
    modules.__path__.append(str(tmp_path))
    yield tmp_path / "lab_tests"
    modules.__path__.remove(str(tmp_path))
    for key in [k for k in sys.modules if k.startswith("app.modules.lab_tests")]:
        del sys.modules[key]


def test_layout_passes_architecture_check(generated):
    checker = _load("check_architecture")
    checker.FOLDERS = True
    assert checker.check(generated) == []
    for layer in gen.LAYERS:
        assert (generated / layer / "__init__.py").exists()


def test_imports_and_registers_routes(generated):
    router = importlib.import_module("app.modules.lab_tests.module").router
    app = FastAPI()
    app.include_router(router)
    routes = {(m, r.path) for r in iter_route_contexts(app.routes) if getattr(r, "methods", None) for m in r.methods}
    base = "/api/v1/lab-tests"
    assert {("GET", base), ("POST", base), ("GET", f"{base}/{{row_id}}"),
            ("PUT", f"{base}/{{row_id}}"), ("DELETE", f"{base}/{{row_id}}")} <= routes
    entity = (generated / "entity" / "lab_tests_entity.py").read_text()
    assert 'TABLE = "lab_test_masters"' in entity


def test_refuses_to_overwrite(generated, capsys):
    assert gen.main(["lab_tests", "--modules-dir", str(generated.parent)]) == 1
    assert "Refusing" in capsys.readouterr().out


def test_dry_run_writes_nothing(tmp_path):
    assert gen.main(["lab_tests", "--dry-run", "--modules-dir", str(tmp_path)]) == 0
    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize("bad", ["LabTests", "lab-tests", "1lab", "a"])
def test_rejects_bad_names(bad, tmp_path):
    assert gen.main([bad, "--modules-dir", str(tmp_path)]) == 2
