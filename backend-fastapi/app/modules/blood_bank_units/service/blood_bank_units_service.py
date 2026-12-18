"""Port of blood-bank-units.service.ts and its mapper.
The QR token is deliberately not returned: only the label endpoint reveals it."""

from sqlalchemy.engine import Connection, Engine

from app.core.blood_bank import db, utils
from app.common.filters.errors import not_found
from app.modules.blood_bank_units.repository import blood_bank_units_repository as repo
from app.modules.blood_bank_units.entity.blood_bank_units_entity import COPIED, TIMES


def _with_donors(conn: Connection, tenant_id: str, rows: list[dict]) -> list[dict]:
    donors = repo.donors_by_id(conn, tenant_id, list({r["donorId"] for r in rows}))
    numbers = {d["id"]: d["donorNumber"] for d in donors}
    return [{**{key: r[key] for key in COPIED},
             **{key: db.iso(r[key]) for key in TIMES},
             "donorNumber": numbers.get(r["donorId"])} for r in rows]


def list_units(request, tenant_id: str, query: dict):
    where, params = [], {}
    for key in ("bloodBankId", "bloodGroup", "status", "donorId"):
        if query.get(key):
            where.append(f't."{key}" = :{key}')
            params[key] = query[key]
    start, end = utils.to_timestamp_range(query.get("from"), query.get("to"))
    if start:
        where.append('t."collectedAt" >= :from_at')
        params["from_at"] = start
    if end:
        where.append('t."collectedAt" < :to_at')
        params["to_at"] = end
    with request.app.state.engine.connect() as conn:
        data, meta, links = repo.list_page(conn, request, tenant_id, where, params)
        return _with_donors(conn, tenant_id, data), meta, links


def get(engine: Engine, tenant_id: str, unit_id: str) -> dict:
    with engine.connect() as conn:
        unit = repo.find_unit(conn, tenant_id, unit_id)
        if not unit:
            raise not_found("Blood unit not found")
        return _with_donors(conn, tenant_id, [unit])[0]
