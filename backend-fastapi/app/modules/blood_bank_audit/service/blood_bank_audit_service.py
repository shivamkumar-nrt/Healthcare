"""Port of blood-bank-audit.{service,mapper}.ts."""

from fastapi import Request
from sqlalchemy.engine import Engine

from app.core.activity import mask
from app.core.blood_bank import db
from app.common.filters.errors import not_found
from app.modules.blood_bank_reports.entity.blood_bank_reports_registry_entity import AUDIT_PREFIX
from app.modules.blood_bank_audit.repository import blood_bank_audit_repository as repo
from app.modules.blood_bank_reports.service.blood_bank_reports_service import date_bounds


def _entry(row: dict) -> dict:
    """Snapshots were masked when written; masking again covers rows written before a
    key joined the sensitive list."""
    return {
        "id": row["id"], "action": row["action"], "entityType": row["entityType"],
        "entityId": row["entityId"], "actorUserId": row["actorUserId"],
        "actorNamespace": row["actorNamespace"], "oldData": mask(row["oldData"]),
        "newData": mask(row["newData"]), "requestId": row["requestId"], "ipAddress": row["ip"],
        "createdAt": db.iso(row["createdAt"]),
    }


def list_entries(engine: Engine, request: Request, tenant_id: str, filters: dict):
    lower, upper = date_bounds(filters.get("from"), filters.get("to"))
    where, params = [f"t.\"entityType\" LIKE '{AUDIT_PREFIX}'"], {}
    for key, column in (("entityType", "entityType"), ("entityId", "entityId"),
                        ("action", "action"), ("userId", "actorUserId")):
        if filters.get(key):
            where.append(f't."{column}" = :{key}')
            params[key] = filters[key]
    for key, value, operator in (("rangeFrom", lower, ">="), ("rangeTo", upper, "<")):
        if value:
            where.append(f't."createdAt" {operator} :{key}')
            params[key] = value
    with engine.connect() as conn:
        data, meta, links = repo.list_page(
            conn, request, tenant_id, _entry, tuple(where), params)
    return data, meta, links


def unit_timeline(engine: Engine, tenant_id: str, unit_id: str) -> list[dict]:
    with engine.connect() as conn:
        if not repo.find_unit(conn, tenant_id, unit_id):
            raise not_found("Blood unit not found")
        events = repo.unit_events(conn, tenant_id, unit_id)
    return [{
        "id": e["id"], "unitId": e["unitId"], "componentId": e["componentId"],
        "eventType": e["eventType"], "fromStatus": e["fromStatus"], "toStatus": e["toStatus"],
        "actorUserId": e["actorUserId"], "refType": e["refType"], "refId": e["refId"],
        "data": mask(e["data"]) or {}, "occurredAt": db.iso(e["occurredAt"]),
    } for e in events]
