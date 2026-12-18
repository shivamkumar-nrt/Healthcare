"""Insurer and TPA queries raised against a pre-authorisation or a claim."""

from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.core import insurance_gateway as gateway
from app.core import insurance_workflow as workflow
from app.core.branches import (
    allowed_branch_ids,
    assert_branch_allowed,
    resolve_branch_for_write,
)
from app.core.insurance import attach, branch_scope, find, iso, journal, load
from app.common.filters.errors import bad_request, not_found
from app.common.guards.auth import User
from app.modules.insurance_queries.repository import insurance_queries_repository as repo
from app.modules.insurance_queries.entity.insurance_queries_entity import (
    ENTITY,
    LINK_AND_TPA,
    LINKED,
    NOT_IN_BRANCH,
    NOT_VIDAL,
    RELATIONS,
    TABLE,
)


def _linked(conn: Connection, entity_type: str, entity_id: str, tenant_id: str,
            branch_id: str) -> dict | None:
    found = LINKED.get(entity_type)
    record = None if found is None else load(conn, found[0], entity_id, tenant_id)
    if record is None or record["branchId"] != branch_id:
        return None
    return {"reference": record[found[1]]}


def _response(conn: Connection, entity: dict) -> dict:
    linked = _linked(conn, entity["entityType"], entity["entityId"], entity["tenantId"],
                     entity["branchId"])
    branch = entity.get("branch")
    return {
        **{k: entity[k] for k in
           ("id", "branchId", "queryNumber", "entityType", "entityId", "queryText", "priority",
            "dueDate", "assignedToName", "response", "remarks", "status", "respondedAt",
            "resolvedAt", "closedAt", "vingsQueryId", "createdAt", "updatedAt")},
        "branchName": None if branch is None else branch["name"],
        "entityReference": None if linked is None else linked["reference"],
        "source": "MANUAL" if entity["source"] is None else entity["source"],
    }


def _out(response: dict) -> dict:
    return {**response, **{k: iso(response[k]) for k in
                           ("respondedAt", "resolvedAt", "closedAt", "createdAt", "updatedAt")}}


def _find(conn: Connection, user: User, row_id: str) -> dict:
    return find(conn, user, TABLE, row_id, "Query not found", RELATIONS)


def list_rows(engine: Engine, user: User, request: Request, query: dict):
    where = ['t."tenantId" = :tenant', 't."deletedAt" IS NULL']
    params = {"tenant": user.tenant_id}
    with engine.connect() as conn:
        branch_scope(conn, request, user, 't."branchId"', where, params)
        rows, meta, links = repo.paginate_ids(conn, query, where, params)
        data = [_out(_response(conn, attach(conn, load(conn, TABLE, row["id"]), RELATIONS)))
                for row in rows]
    return data, meta, links


def get(engine: Engine, user: User, row_id: str) -> dict:
    with engine.connect() as conn:
        return _out(_response(conn, _find(conn, user, row_id)))


def _content(conn: Connection, user: User, dto_: dict, branch_id: str) -> dict:
    if not _linked(conn, dto_["entityType"], dto_["entityId"], user.tenant_id, branch_id):
        raise bad_request(NOT_IN_BRANCH)
    priority = dto_.get("priority")
    return {"entityType": dto_["entityType"], "entityId": dto_["entityId"],
            "queryText": dto_["queryText"].strip(),
            "priority": "MEDIUM" if priority is None else priority,
            "dueDate": dto_.get("dueDate") or None}


def _number(conn: Connection, user: User, branch_id: str) -> str:
    return workflow.next_number(conn, TABLE, "queryNumber", user.tenant_id, branch_id, "QRY")


def _created(conn: Connection, request: Request, user: User, values: dict) -> dict:
    row_id = workflow.insert(conn, TABLE, {"tenantId": user.tenant_id, **values})
    hydrated = _find(conn, user, row_id)
    journal(conn, request, user, "CREATE", ENTITY, row_id, None, hydrated)
    return _out(_response(conn, hydrated))


def create(engine: Engine, user: User, request: Request, dto_: dict) -> dict:
    with engine.begin() as conn:
        branch_id = resolve_branch_for_write(conn, user, dto_.get("branchId"))
        content = _content(conn, user, dto_, branch_id)
        return _created(conn, request, user, {
            "branchId": branch_id, "queryNumber": _number(conn, user, branch_id), **content,
            "status": "OPEN"})


def _change(conn: Connection, request: Request, user: User, entity: dict, values: dict) -> dict:
    old = _response(conn, entity)
    workflow.save(conn, user, TABLE, entity["id"], values)
    hydrated = _find(conn, user, entity["id"])
    journal(conn, request, user, "UPDATE", ENTITY, entity["id"], old, hydrated)
    return _out(_response(conn, hydrated))


def update(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    with engine.begin() as conn:
        entity = _find(conn, user, row_id)
        if entity["status"] != "OPEN":
            raise bad_request("Only an open query can be edited.")
        branch_id = resolve_branch_for_write(conn, user, dto_.get("branchId"))
        content = _content(conn, user, dto_, branch_id)
        # NestJS saves with the old branch relation still loaded, which wins over the new id.
        if entity["branch"] is None:
            content["branchId"] = branch_id
        return _change(conn, request, user, entity, content)


def remove(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    with engine.begin() as conn:
        entity = _find(conn, user, row_id)
        if entity["status"] != "OPEN":
            raise bad_request("Only an open query can be deleted.")
        old = _response(conn, entity)
        repo.soft_delete(conn, entity["id"], user.tenant_id)
        journal(conn, request, user, "DELETE", ENTITY, entity["id"], old, None)
        return _out(old)


def _step(engine: Engine, user: User, request: Request, row_id: str, allowed, message: str,
          values) -> dict:
    """One status move: refuse unless `allowed`, then store what `values(entity)` gives."""
    with engine.begin() as conn:
        entity = _find(conn, user, row_id)
        if not allowed(entity["status"]):
            raise bad_request(message)
        return _change(conn, request, user, entity, values(entity))


def assign(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    return _step(engine, user, request, row_id, lambda s: s == "OPEN",
                 "Only an open query can be assigned.",
                 lambda _: {"assignedToName": dto_["assignedToName"].strip(),
                            "status": "ASSIGNED"})


def start_progress(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    return _step(engine, user, request, row_id, lambda s: s == "ASSIGNED",
                 "Only an assigned query can be moved to in-progress.",
                 lambda _: {"status": "IN_PROGRESS"})


def review(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    return _step(engine, user, request, row_id, lambda s: s == "RESPONDED",
                 "Only a responded query can be sent for review.",
                 lambda _: {"status": "UNDER_REVIEW"})


def resolve(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    return _step(
        engine, user, request, row_id, lambda s: s in ("RESPONDED", "UNDER_REVIEW"),
        "Only a responded or under-review query can be resolved.",
        lambda entity: {"status": "RESOLVED",
                        "remarks": (dto_.get("remarks") or "").strip() or entity["remarks"],
                        "resolvedAt": datetime.now(UTC)})


def close(engine: Engine, user: User, request: Request, row_id: str) -> dict:
    return _step(engine, user, request, row_id, lambda s: s != "CLOSED",
                 "This query is already closed.",
                 lambda _: {"status": "CLOSED", "closedAt": datetime.now(UTC)})


def _is_vidal(tpa: dict | None, reference: str | None) -> bool:
    return workflow.is_vidal({"tpa": tpa}) or bool(reference and reference.startswith("VINGS-"))


def _record(conn: Connection, user: User, table: str, row_id: str) -> dict | None:
    record = load(conn, table, row_id, user.tenant_id)
    return None if record is None else attach(conn, record, LINK_AND_TPA)


def respond(engine: Engine, user: User, request: Request, row_id: str, dto_: dict) -> dict:
    reply = dto_["response"].strip()
    with engine.begin() as conn:
        entity = _find(conn, user, row_id)
        if entity["status"] not in ("ASSIGNED", "IN_PROGRESS"):
            raise bad_request("Only an assigned or in-progress query can be responded to.")
        values = {"response": reply, "status": "RESPONDED", "respondedAt": datetime.now(UTC)}
        kind = entity["entityType"]
        if kind in ("PRE_AUTHORIZATION", "CASHLESS_CLAIM"):
            record = _record(conn, user, LINKED[kind][0], entity["entityId"]) or {}
            column = "externalReference" if kind == "PRE_AUTHORIZATION" else "settlementReference"
            reference = record.get(column)
            tpa = (record.get("patientInsuranceLink") or {}).get("tpa")
            if _is_vidal(tpa, reference) or entity["source"] == "VINGS":
                number = record.get(LINKED[kind][1])
                result = gateway.vings(conn, user.tenant_id, entity["branchId"], "query_reply", {
                    "vingsPreAuthId": reference or number or "",
                    "queryId": entity["vingsQueryId"] or entity["queryNumber"],
                    "replyText": reply})
                values["remarks"] = workflow.append(
                    entity["remarks"], f"VINGS ({result['mode']}): {result['remarks']}")
        return _change(conn, request, user, entity, values)


# --- inbound queries from VINGS -------------------------------------------

def _record_is_vidal(entity_type: str, record: dict) -> bool:
    column = ("externalReference" if entity_type == "PRE_AUTHORIZATION"
              else "settlementReference")
    return _is_vidal((record.get("patientInsuranceLink") or {}).get("tpa"), record[column])


def _target(entity_type: str, record: dict) -> dict:
    pre_auth = entity_type == "PRE_AUTHORIZATION"
    column, number = (("externalReference", "preAuthNumber") if pre_auth
                      else ("settlementReference", "claimNumber"))
    return {"entityType": entity_type, "entityId": record["id"], "branchId": record["branchId"],
            "vingsReferenceId": record[column] or record[number],
            "memberId": (record.get("patientInsuranceLink") or {}).get("memberId"),
            "preAuth": record if pre_auth else None}


def _named_target(conn: Connection, user: User, entity_type: str, entity_id: str) -> dict:
    record = _record(conn, user, LINKED[entity_type][0], entity_id)
    if record is None:
        raise not_found("Pre-authorization not found" if entity_type == "PRE_AUTHORIZATION"
                        else "Cashless claim not found")
    assert_branch_allowed(conn, user, record["branchId"])
    if not _record_is_vidal(entity_type, record):
        raise bad_request(NOT_VIDAL)
    return _target(entity_type, record)


def _open_targets(conn: Connection, user: User, branch_ids: list[str]) -> list[dict]:
    targets = []
    for entity_type, statuses in (
            ("PRE_AUTHORIZATION",
             ("SUBMITTED", "UNDER_REVIEW", "QUERY", "APPROVED", "PARTIALLY_APPROVED")),
            ("CASHLESS_CLAIM", ("SUBMITTED", "APPROVED", "PARTIALLY_APPROVED"))):
        table = LINKED[entity_type][0]
        ids = repo.open_target_ids(conn, table, user.tenant_id, branch_ids, statuses)
        for row_id in ids:
            record = _record(conn, user, table, row_id)
            if _record_is_vidal(entity_type, record):
                targets.append(_target(entity_type, record))
    return targets


def _nothing_to_fetch(mode: str) -> dict:
    return {"mode": mode, "fetchedCount": 0, "importedCount": 0, "skippedCount": 0,
            "remarks": "No active Vidal Health (VINGS) pre-authorizations or cashless claims"
                       " found in this branch to fetch queries for.",
            "queries": []}


def sync_vings(engine: Engine, user: User, request: Request, dto_: dict) -> dict:
    active = request.headers.get("x-active-branch-id")
    with engine.connect() as conn:
        if dto_.get("entityType") and dto_.get("entityId"):
            targets = [_named_target(conn, user, dto_["entityType"], dto_["entityId"])]
        else:
            if dto_.get("branchId"):
                branch_ids = [resolve_branch_for_write(conn, user, dto_["branchId"])]
            else:
                branch_ids = allowed_branch_ids(conn, user, active)
            targets = _open_targets(conn, user, branch_ids) if branch_ids else []
        if not targets:
            fallback = dto_.get("branchId")
            if fallback is None:
                fallback = next(iter(allowed_branch_ids(conn, user, active)), None)
            mode = (gateway.vings_config(conn, user.tenant_id, fallback)["mode"] if fallback
                    else "SIMULATION")
            return _nothing_to_fetch(mode)

    mode, fetched, skipped, imported = "SIMULATION", 0, 0, []
    for target in targets:
        # One transaction per record, so a failed fetch keeps what was already imported.
        with engine.begin() as conn:
            result = gateway.vings(conn, user.tenant_id, target["branchId"], "queries", {
                k: target[k] for k in ("vingsReferenceId", "entityType", "memberId")
                if target[k] is not None})
            mode = result["mode"]
            for inbound in result["queries"]:
                fetched += 1
                if repo.vings_query_exists(conn, user.tenant_id, inbound["vingsQueryId"]):
                    skipped += 1
                    continue
                priority = inbound.get("priority")
                imported.append(_created(conn, request, user, {
                    "branchId": target["branchId"],
                    "queryNumber": _number(conn, user, target["branchId"]),
                    "entityType": target["entityType"], "entityId": target["entityId"],
                    "queryText": inbound["queryText"].strip(),
                    "priority": "HIGH" if priority is None else priority,
                    "dueDate": inbound.get("dueDate"), "status": "OPEN", "source": "VINGS",
                    "vingsQueryId": inbound["vingsQueryId"],
                    "remarks": inbound.get("remarks")
                    or f"Imported from Vidal VINGS ({mode}) for reference"
                       f" {target['vingsReferenceId']}."}))
                pre_auth = target["preAuth"]
                if pre_auth and pre_auth["status"] in ("SUBMITTED", "UNDER_REVIEW"):
                    workflow.save(conn, user, "pre_authorizations", pre_auth["id"],
                                  {"status": "QUERY"})
                    pre_auth["status"] = "QUERY"

    count = len(imported)
    if count:
        noun = "query" if count == 1 else "queries"
        remarks = f"Imported {count} new inbound {noun} from Vidal VINGS ({mode})."
    elif skipped:
        remarks = f"All {skipped} Vidal VINGS queries are already synced in EMR."
    else:
        remarks = f"No new inbound queries found on Vidal VINGS portal ({mode})."
    return {"mode": mode, "fetchedCount": fetched, "importedCount": count,
            "skippedCount": skipped, "remarks": remarks, "queries": imported}
