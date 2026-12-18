"""Generates a complete CRUD module in the final layered layout (modelled on departments).

    python scripts/new_module.py lab_tests                 # table defaults to the module name
    python scripts/new_module.py lab_tests --table lab_test_masters
    python scripts/new_module.py lab_tests --dry-run       # print the files, write nothing

Never overwrites: if app/modules/<name> exists it stops. The generated module expects a table with
id, "tenantId", name, description, "isActive", "createdAt", "updatedAt", "deletedAt" (the SQL to
create it is printed). Edit entity/ + dto/ + repository/ to match your real columns.
"""

import argparse
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODULES = ROOT / "app" / "modules"
NAME = re.compile(r"^[a-z][a-z0-9_]{1,40}$")
LAYERS = ("controller", "service", "repository", "entity", "dto")

MODULE = '''"""__TITLE__ module wiring. The app loader serves `router` from here."""

from app.modules.__N__.controller.__N___controller import router

__all__ = ["router"]
'''

ENTITY = '''"""__TITLE__ entity: table mapping, column lists and list-query config."""

from app.common.pipes.pagination import Config

TABLE = "__TABLE__"
FIELDS = ("name", "description", "isActive")

SELECT = 'x.id, x.name, x.description, x."isActive", x."createdAt", x."updatedAt"'
COLUMNS = {name: f'x."{name}"' for name in (*FIELDS, "createdAt", "updatedAt")}
# Every query is scoped to the caller's clinic and hides soft-deleted rows.
SCOPED = 'x."tenantId" = :tenant AND x."deletedAt" IS NULL'
PAGINATION = Config(
    columns=COLUMNS,
    sortable=("name", "isActive", "createdAt", "updatedAt"),
    searchable=("name", "description"),
    filterable={"isActive": ("$eq",)},
    default_sort=(("name", "ASC"),),
)
'''

DTO = '''"""Request validation schema for __N__."""

from app.common.pipes.validation import Boolean, String

__S___BODY = {
    "name": String(120, required=True, min_length=2),
    "description": String(1000),
    "isActive": Boolean(),
}
'''

REPOSITORY = '''"""All SQL for __N__. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.__N__.entity.__N___entity import PAGINATION, SCOPED, SELECT, TABLE


def find_all(conn: Connection, tenant_id: str, extra: str = "", **params) -> list:
    return conn.execute(
        text(f"SELECT {SELECT} FROM {TABLE} x WHERE {SCOPED}{extra}"),
        {"tenant": tenant_id, **params},
    ).mappings().all()


def paginate_all(conn: Connection, tenant_id: str, query: dict):
    return paginate(
        conn, query, PAGINATION, select=SELECT, source=f"{TABLE} x",
        where=[SCOPED], params={"tenant": tenant_id},
    )


def insert(conn: Connection, values: dict):
    return conn.execute(
        text(
            f'INSERT INTO {TABLE} ("tenantId", name, description, "isActive")'
            " VALUES (:tenant, :name, :description, :isActive) RETURNING id"
        ),
        values,
    ).scalar_one()


def update(conn: Connection, values: dict) -> None:
    conn.execute(
        text(
            f"UPDATE {TABLE} SET name = :name, description = :description,"
            ' "isActive" = :isActive, "updatedAt" = now()'
            ' WHERE id = :id AND "tenantId" = :tenant AND "deletedAt" IS NULL'
        ),
        values,
    )


def soft_delete(conn: Connection, tenant_id: str, row_id: str) -> None:
    conn.execute(
        text(
            f'UPDATE {TABLE} SET "deletedAt" = now() WHERE id = :id AND "tenantId" = :tenant'
            ' AND "deletedAt" IS NULL'
        ),
        {"id": row_id, "tenant": tenant_id},
    )
'''

SERVICE = '''"""__TITLE__ business logic. No SQL here (repository) and no HTTP here (controller)."""

from sqlalchemy.engine import Connection, Engine

from app.common.filters.errors import bad_request, not_found
from app.common.interceptors.response import iso_utc
from app.modules.__N__.entity.__N___entity import FIELDS
from app.modules.__N__.repository import __N___repository as repo


def _response(row) -> dict:
    return {
        **{key: row[key] for key in FIELDS},
        "id": str(row["id"]),
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def _find(conn: Connection, tenant_id: str, row_id: str):
    rows = repo.find_all(conn, tenant_id, " AND x.id = :id", id=row_id)
    if not rows:
        raise not_found("__LABEL__ not found")
    return rows[0]


def _assert_unique_name(conn: Connection, tenant_id: str, name: str, exclude=None) -> None:
    rows = repo.find_all(conn, tenant_id, " AND LOWER(x.name) = :name LIMIT 1", name=name.lower())
    if rows and str(rows[0]["id"]) != str(exclude):
        raise bad_request("__LABEL__ name already exists.")


def list___N__(engine: Engine, tenant_id: str, query: dict):
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_all(conn, tenant_id, query)
        return [_response(row) for row in rows], meta, links


def get___S__(engine: Engine, tenant_id: str, row_id: str) -> dict:
    with engine.connect() as conn:
        return _response(_find(conn, tenant_id, row_id))


def create___S__(engine: Engine, tenant_id: str, dto: dict) -> dict:
    name = dto["name"].strip()
    with engine.begin() as conn:
        _assert_unique_name(conn, tenant_id, name)
        row_id = repo.insert(conn, {
            "tenant": tenant_id, "name": name,
            "description": (dto.get("description") or "").strip() or None,
            "isActive": dto.get("isActive", True),
        })
    return get___S__(engine, tenant_id, str(row_id))


def update___S__(engine: Engine, tenant_id: str, row_id: str, dto: dict) -> dict:
    with engine.begin() as conn:
        row = _find(conn, tenant_id, row_id)
        name = dto["name"].strip()
        if name.lower() != row["name"].lower():
            _assert_unique_name(conn, tenant_id, name, row["id"])
        repo.update(conn, {
            "id": row_id, "tenant": tenant_id, "name": name,
            "description": (dto.get("description") or "").strip() or None,
            "isActive": dto.get("isActive", row["isActive"]),
        })
    return get___S__(engine, tenant_id, row_id)


def delete___S__(engine: Engine, tenant_id: str, row_id: str) -> dict:
    with engine.begin() as conn:
        result = _response(_find(conn, tenant_id, row_id))
        repo.soft_delete(conn, tenant_id, row_id)
    return result
'''

CONTROLLER = '''"""__TITLE__ controller: HTTP routes only. Logic lives in the service layer."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.filters.errors import bad_request
from app.common.guards.auth import User, is_uuid
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import paginated, success
from app.common.pipes.pagination import parse_query
from app.common.pipes.validation import read_json, validate
from app.modules.__N__.dto.__N___dto import __S___BODY
from app.modules.__N__.service import __N___service as service

READ = require_permission("tenant:__N__:read")
CREATE = require_permission("tenant:__N__:create")
UPDATE = require_permission("tenant:__N__:update")
DELETE = require_permission("tenant:__N__:delete")

router = APIRouter(prefix="/api/v1/__PATH__", tags=["tenant-__PATH__"])


def _row_id(value: str) -> str:
    if not is_uuid(value):
        raise bad_request("Id is not valid.")
    return value


@router.get("")
def list___N__(request: Request, user: User = Depends(READ)):
    rows, meta, links = service.list___N__(
        request.app.state.engine, user.tenant_id, parse_query(request)
    )
    return paginated(rows, meta, links, "__TITLE__ retrieved successfully")


@router.get("/{row_id}")
def get___S__(row_id: str, request: Request, user: User = Depends(READ)):
    data = service.get___S__(request.app.state.engine, user.tenant_id, _row_id(row_id))
    return success(data, "__LABEL__ retrieved successfully")


@router.post("", status_code=201)
async def create___S__(request: Request, user: User = Depends(CREATE)):
    dto = validate(await read_json(request), __S___BODY)
    data = await run_in_threadpool(
        service.create___S__, request.app.state.engine, user.tenant_id, dto
    )
    return success(data, "__LABEL__ created successfully")


@router.put("/{row_id}")
async def update___S__(row_id: str, request: Request, user: User = Depends(UPDATE)):
    dto = validate(await read_json(request), __S___BODY)
    row_id = _row_id(row_id)
    data = await run_in_threadpool(
        service.update___S__, request.app.state.engine, user.tenant_id, row_id, dto
    )
    return success(data, "__LABEL__ updated successfully")


@router.delete("/{row_id}")
def delete___S__(row_id: str, request: Request, user: User = Depends(DELETE)):
    data = service.delete___S__(request.app.state.engine, user.tenant_id, _row_id(row_id))
    return success(data, "__LABEL__ deleted successfully")
'''

SQL_HINT = '''-- Migration to create the table the generated module expects (adapt, then add it
-- to your migrations; the generator never touches the database):
CREATE TABLE "__TABLE__" (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenantId"  uuid NOT NULL REFERENCES tenants(id),
  name        varchar(120) NOT NULL,
  description varchar(1000),
  "isActive"  boolean NOT NULL DEFAULT true,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "deletedAt" timestamptz
);
-- Permissions to seed: tenant:__N__:read / create / update / delete
'''


def singular(name: str) -> str:
    if name.endswith("ies"):
        return name[:-3] + "y"
    if name.endswith("s") and not name.endswith("ss"):
        return name[:-1]
    return name


def render(name: str, table: str) -> dict[str, str]:
    """Relative path -> file text for the whole module."""
    single = singular(name)
    if single == name:
        single = f"{name}_item"  # keeps list_x and get_x different functions
    title = name.replace("_", " ").title()
    label = single.replace("_", " ").title()
    values = {"__N__": name, "__S__": single, "__TABLE__": table, "__TITLE__": title,
              "__LABEL__": label, "__PATH__": name.replace("_", "-")}

    def fill(text: str) -> str:
        for key in sorted(values, key=len, reverse=True):
            text = text.replace(key, values[key])
        return text

    files = {
        "__init__.py": "", "module.py": MODULE,
        f"controller/{name}_controller.py": CONTROLLER,
        f"service/{name}_service.py": SERVICE,
        f"repository/{name}_repository.py": REPOSITORY,
        f"entity/{name}_entity.py": ENTITY,
        f"dto/{name}_dto.py": DTO,
    }
    files.update({f"{layer}/__init__.py": "" for layer in LAYERS})
    out = {path: fill(body) for path, body in files.items()}
    # __S___BODY must read like a constant: SINGULAR_BODY
    return {p: t.replace(f"{single}_BODY", f"{single.upper()}_BODY") for p, t in out.items()}, fill(SQL_HINT)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("name", help="module name, snake_case, e.g. lab_tests")
    parser.add_argument("--table", help="database table (default: the module name)")
    parser.add_argument("--dry-run", action="store_true", help="print what would be written")
    parser.add_argument("--modules-dir", type=Path, default=MODULES, help=argparse.SUPPRESS)
    args = parser.parse_args(argv)
    if not NAME.match(args.name):
        print("Name must be snake_case: lowercase letters, digits, underscores (e.g. lab_tests).")
        return 2
    table = args.table or args.name
    if not re.match(r"^[a-z_][a-z0-9_]*$", table):
        print("Table must be a plain lowercase identifier.")
        return 2
    target = args.modules_dir / args.name
    if target.exists():
        print(f"Refusing to overwrite: {target} already exists.")
        return 1
    files, hint = render(args.name, table)
    for path in files:
        print(("would write " if args.dry_run else "write ") + str(target / path))
    if not args.dry_run:
        for path, body in files.items():
            (target / path).parent.mkdir(parents=True, exist_ok=True)
            (target / path).write_text(body, encoding="utf-8", newline="\n")
    print("\n" + hint)
    print("Next: python scripts/check_architecture.py --strict --folders; "
          f"copy tests/templates/module_test_template.py to tests/test_{args.name}.py")
    return 0


if __name__ == "__main__":
    sys.exit(main())
