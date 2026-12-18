"""Port of blood-bank-transfusions.service.ts."""

import json
from datetime import datetime

from sqlalchemy.engine import Engine

from app.core.blood_bank import codes, core, db, http
from app.core.blood_bank.utils import parse_date
from app.common.filters.errors import ApiError, not_found
from app.modules.blood_bank_transfusions.repository import blood_bank_transfusions_repository as repo
from app.modules.blood_bank_transfusions.entity.blood_bank_transfusions_entity import (
    CONFIG, DUPLICATE, ENTITY, FUTURE_TOLERANCE, MAX_MONITORING_ENTRIES,
    MAX_OBSERVATION_JSON_LENGTH, TABLE)

def response(row: dict) -> dict:
    return {
        **{k: row[k] for k in ("id", "transfusionNumber", "patientId", "requestId", "issueId",
                               "componentId", "unitId", "status", "recordedByUserId",
                               "remarks")},
        "startedAt": db.iso(row["startedAt"]),
        "endedAt": db.iso(row["endedAt"]),
        "monitoring": row["monitoring"] if row["monitoring"] is not None else [],
    }


def equals(query: dict, columns: tuple) -> tuple[tuple, dict]:
    """applyEquals: (where, params) for the filters that were given a value."""
    given = [c for c in columns if query.get(c)]
    return tuple(f't."{c}" = :{c}' for c in given), {c: query[c] for c in given}


def assert_not_future(value: datetime, field: str) -> None:
    if value > db.now() + FUTURE_TOLERANCE:
        raise http.bad_request(f"{field} cannot be in the future")


def list_transfusions(request, tenant_id: str, query: dict):
    where, params = equals(query, ("status", "patientId", "requestId", "issueId"))
    with request.app.state.engine.connect() as conn:
        return http.list_page(conn, request, CONFIG, TABLE, tenant_id, response,
                              where=where, params=params)


def _require(conn, tenant_id: str, transfusion_id: str, *, lock: bool = False) -> dict:
    found = repo.find_transfusion(conn, tenant_id, transfusion_id, lock=lock)
    if not found:
        raise not_found("Transfusion not found")
    return found


def get(engine: Engine, tenant_id: str, transfusion_id: str) -> dict:
    with engine.connect() as conn:
        return response(_require(conn, tenant_id, transfusion_id))


def _lock_started(conn, tenant_id: str, transfusion_id: str) -> dict:
    found = _require(conn, tenant_id, transfusion_id, lock=True)
    if found["status"] != "STARTED":
        raise ApiError(409, f"Transfusion is {found['status']};"
                            " only a STARTED transfusion can change")
    return found


def _lock_issue(conn, tenant_id: str, issue_id: str) -> dict:
    issue = repo.find_issue(conn, tenant_id, issue_id, lock=True)
    if not issue:
        raise not_found("Issue not found")
    return issue


def create(engine: Engine, ctx: core.Ctx, dto: dict) -> dict:
    tenant = ctx.tenant_id
    started = parse_date(dto["startedAt"]) if dto.get("startedAt") else db.now()
    assert_not_future(started, "startedAt")
    with engine.connect() as conn:
        preview = repo.find_issue(conn, tenant, dto["issueId"])
    if not preview:
        raise not_found("Issue not found")

    with db.unique_conflict(DUPLICATE), engine.begin() as conn:
        component = core.lock_component(conn, tenant, preview["componentId"])
        issue = _lock_issue(conn, tenant, dto["issueId"])
        if issue["status"] != "ISSUED":
            raise ApiError(409, f"Issue is {issue['status']};"
                                " a transfusion can only start for an ISSUED unit")
        if component["status"] != "ISSUED":
            raise ApiError(409, f"Blood component is {component['status']};"
                                " it must be ISSUED to transfuse")
        request = repo.find_request(conn, tenant, issue["requestId"])
        if not request or request["patientId"] != issue["patientId"]:
            raise ApiError(409, "Issue does not match the request patient")
        if repo.count_for_issue(conn, tenant, issue["id"]):
            raise ApiError(409, DUPLICATE)

        number = codes.next_number(conn, tenant, "TRANSFUSION", "TRF")
        saved = repo.insert_transfusion(conn, {
            "tenantId": tenant, "transfusionNumber": number, "patientId": issue["patientId"],
            "requestId": issue["requestId"], "issueId": issue["id"],
            "componentId": component["id"], "unitId": component["unitId"],
            "startedAt": started, "endedAt": None, "status": "STARTED",
            "recordedByUserId": ctx.user_id, "monitoring": [], "remarks": dto.get("remarks"),
        })
        core.record_event(
            conn, tenant, unit_id=component["unitId"], component_id=component["id"],
            event_type="TRANSFUSION_STARTED", ref_type="transfusion", ref_id=saved["id"],
            data={"issueId": issue["id"]}, occurred_at=started, actor_user_id=ctx.user_id)
        core.audit(conn, ctx, "CREATE", ENTITY, saved["id"], None,
                   {"transfusionNumber": number, "issueId": issue["id"], "status": "STARTED"})
        return response(saved)


def add_monitoring(engine: Engine, ctx: core.Ctx, transfusion_id: str, dto: dict) -> dict:
    recorded = parse_date(dto["recordedAt"]) if dto.get("recordedAt") else db.now()
    assert_not_future(recorded, "recordedAt")
    observation = dto["observation"]
    serialised = json.dumps(observation, separators=(",", ":"), ensure_ascii=False)
    # JavaScript string length counts UTF-16 units.
    if len(serialised.encode("utf-16-le", "surrogatepass")) // 2 > MAX_OBSERVATION_JSON_LENGTH:
        raise http.bad_request("Observation is too large")

    with engine.begin() as conn:
        transfusion = _lock_started(conn, ctx.tenant_id, transfusion_id)
        monitoring = transfusion["monitoring"] or []
        if len(monitoring) >= MAX_MONITORING_ENTRIES:
            raise ApiError(409, f"A transfusion holds at most {MAX_MONITORING_ENTRIES}"
                                " monitoring entries")
        saved = repo.update_transfusion(conn, transfusion, {"monitoring": [
            *monitoring,
            {**observation, "recordedAt": db.iso(recorded), "recordedByUserId": ctx.user_id},
        ]})
        # Readings are clinical data; the audit entry records only that one was added.
        core.audit(conn, ctx, "UPDATE", ENTITY, transfusion_id,
                   {"monitoringCount": len(monitoring)},
                   {"monitoringCount": len(monitoring) + 1})
        return response(saved)


def complete(engine: Engine, ctx: core.Ctx, transfusion_id: str) -> dict:
    tenant = ctx.tenant_id
    with engine.connect() as conn:
        preview = _require(conn, tenant, transfusion_id)

    with engine.begin() as conn:
        component = core.lock_component(conn, tenant, preview["componentId"])
        transfusion = _lock_started(conn, tenant, transfusion_id)
        issue = _lock_issue(conn, tenant, transfusion["issueId"])
        saved = repo.update_transfusion(conn, transfusion,
                                        {"status": "COMPLETED", "endedAt": db.now()})
        repo.update_issue(conn, issue, {"status": "TRANSFUSED"})
        # TRANSFUSED is terminal: the component can never be reissued.
        core.move_component(conn, ctx, component, "TRANSFUSED",
                            event_type="TRANSFUSION_COMPLETED", ref_type="transfusion",
                            ref_id=transfusion_id, data={"issueId": issue["id"]})
        core.audit(conn, ctx, "STATUS_CHANGE", ENTITY, transfusion_id,
                   {"status": "STARTED"}, {"status": "COMPLETED"})
        return response(saved)


def stop(engine: Engine, ctx: core.Ctx, transfusion_id: str, reason: str) -> dict:
    tenant = ctx.tenant_id
    with engine.begin() as conn:
        transfusion = _lock_started(conn, tenant, transfusion_id)
        component = repo.find_component(conn, tenant, transfusion["componentId"])
        if not component:
            raise not_found("Blood component not found")
        now = db.now()
        remarks = transfusion["remarks"]
        saved = repo.update_transfusion(conn, transfusion, {
            "status": "STOPPED", "endedAt": now,
            "remarks": f"{remarks}\nStopped: {reason}" if remarks else f"Stopped: {reason}"})
        # The component stays ISSUED so an unused bag can still be returned.
        core.record_event(
            conn, tenant, unit_id=component["unitId"], component_id=component["id"],
            event_type="TRANSFUSION_STOPPED", ref_type="transfusion", ref_id=transfusion_id,
            data={"reason": reason}, occurred_at=now, actor_user_id=ctx.user_id)
        core.audit(conn, ctx, "STATUS_CHANGE", ENTITY, transfusion_id,
                   {"status": "STARTED"}, {"status": "STOPPED", "reason": reason})
        return response(saved)
