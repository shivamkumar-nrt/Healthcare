"""The eleven insurance masters. One CRUD flow; each `Master` (entity.py, built in
service_masters.py) says what differs."""

from decimal import Decimal

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.common.guards.auth import User
from app.core.branches import resolve_branch_for_write
from app.common.filters.errors import bad_request
from app.core.insurance import iso, journal
from app.modules.insurance_masters.repository import insurance_masters_repository as repo
from app.modules.insurance_masters.entity.insurance_masters_entity import Master
from app.modules.insurance_masters.service.insurance_masters_masters_service import related_name


def _response(spec: Master, entity: dict, counts: dict) -> dict:
    return {
        "id": entity["id"], "branchId": entity["branchId"],
        "branchName": related_name(entity, "branch"),
        **spec.response(entity, counts),
        "isActive": entity["isActive"],
        "createdAt": iso(entity["createdAt"]), "updatedAt": iso(entity["updatedAt"]),
    }


def _counts(spec: Master, conn: Connection, tenant_id: str, row_id: str) -> dict:
    if spec.counts is None:
        return {}
    return spec.counts(conn, tenant_id, [row_id]).get(row_id, spec.no_counts)


def _find(spec: Master, conn: Connection, user: User, row_id: str) -> dict:
    return repo.find_row(conn, user, spec.table, row_id, spec.missing, spec.relations)


def list_rows(spec: Master, engine: Engine, user: User, request: Request, query: dict):
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_rows(conn, spec, request, user, query)
        entities = [repo.hydrate(conn, spec.table, row["id"], spec.relations) for row in rows]
        counts = {}
        if spec.counts and entities:
            counts = spec.counts(conn, user.tenant_id, [e["id"] for e in entities])
        data = [_response(spec, e, counts.get(e["id"], spec.no_counts)) for e in entities]
    return data, meta, links


def get_row(spec: Master, engine: Engine, user: User, row_id: str) -> dict:
    with engine.connect() as conn:
        entity = _find(spec, conn, user, row_id)
        return _response(spec, entity, _counts(spec, conn, user.tenant_id, entity["id"]))


def _assert_unique(spec: Master, conn: Connection, tenant_id: str, branch_id: str, dto_: dict,
                   columns: dict, exclude: str | None = None) -> None:
    if spec.unique is None:
        return
    condition, params, message = spec.unique(dto_, columns)
    params = {**params, "tenant": tenant_id, "branch": branch_id}
    if repo.exists_duplicate(conn, spec.table, condition, params, exclude):
        raise bad_request(message)


def _prepare(spec: Master, conn: Connection, user: User, dto_: dict) -> tuple[str, dict]:
    branch_id = resolve_branch_for_write(conn, user, dto_.get("branchId"))
    columns = spec.normalize(dto_)
    if spec.check:
        spec.check(conn, user.tenant_id, branch_id, dto_, columns)
    return branch_id, columns


def _maybe_crash(spec: Master, dto_: dict) -> None:
    if spec.crash and spec.crash(dto_):
        raise TypeError(f"{spec.table}: null where the NestJS service needs a number")


def create_row(spec: Master, engine: Engine, user: User, request: Request, dto_: dict) -> dict:
    with engine.begin() as conn:
        branch_id, columns = _prepare(spec, conn, user, dto_)
        _assert_unique(spec, conn, user.tenant_id, branch_id, dto_, columns)
        _maybe_crash(spec, dto_)
        values = {"tenantId": user.tenant_id, "branchId": branch_id, **columns}
        row_id = repo.insert_row(conn, spec.table, values)
        entity = _find(spec, conn, user, row_id)
        journal(conn, request, user, "CREATE", spec.entity_type, row_id, None, entity)
        return _response(spec, entity, spec.no_counts)


def _differs(old, new) -> bool:
    if old is None or new is None:
        return old is not new
    if isinstance(new, (bool, int)):
        return old != new
    if isinstance(old, str) and isinstance(new, str):
        return old != new
    return Decimal(str(old)) != Decimal(str(new))


def update_row(spec: Master, engine: Engine, user: User, request: Request, row_id: str,
               dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = _find(spec, conn, user, row_id)
        counts = _counts(spec, conn, user.tenant_id, entity["id"])
        old = _response(spec, entity, counts)
        branch_id, columns = _prepare(spec, conn, user, dto_)
        _assert_unique(spec, conn, user.tenant_id, branch_id, dto_, columns, entity["id"])
        _maybe_crash(spec, dto_)
        values = {"branchId": branch_id, **columns}
        # TypeORM: a relation that was loaded wins over its changed foreign key.
        for relation, (column, _, _) in spec.relations.items():
            if entity.get(relation) is not None:
                values.pop(column, None)
        changed = {k: v for k, v in values.items() if _differs(entity[k], v)}
        if changed:
            repo.update_row(conn, spec.table, changed, entity["id"], user.tenant_id)
        hydrated = _find(spec, conn, user, entity["id"])
        journal(conn, request, user, "UPDATE", spec.entity_type, entity["id"], old, hydrated)
        return _response(spec, hydrated, counts)


def delete_row(spec: Master, engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        entity = _find(spec, conn, user, row_id)
        old = _response(spec, entity, _counts(spec, conn, user.tenant_id, entity["id"]))
        repo.soft_delete_row(conn, spec.table, entity["id"], user.tenant_id)
        journal(conn, request, user, "DELETE", spec.entity_type, entity["id"], old, None)
        return old
