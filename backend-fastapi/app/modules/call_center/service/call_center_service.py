"""Call centre call logs. Port of call-center.service.ts."""

import base64
import datetime as dt
import json
import re
import time

from sqlalchemy.engine import Connection, Engine

from app.core import iso_dates
from app.common.guards.auth import User
from app.common.filters.errors import not_found
from app.common.interceptors.response import iso_utc
from app.modules.call_center.repository import call_center_repository as repo
from app.modules.call_center.entity.call_center_entity import DIRECTIONS, STATUSES  # noqa: F401

def _instant(value: dt.datetime | None) -> str | None:
    # startedAt and endedAt are written by the application in local time.
    return iso_utc(value.astimezone(dt.UTC)) if value else None


def _response(row) -> dict:
    found = dict(row)
    for key in ("id", "patientId", "agentUserId"):
        found[key] = str(found[key]) if found[key] else None
    found["startedAt"] = _instant(found["startedAt"])
    found["endedAt"] = _instant(found["endedAt"])
    found["createdAt"] = iso_utc(found["createdAt"])
    found["updatedAt"] = iso_utc(found["updatedAt"])
    found["transcript"] = [] if found["transcript"] is None else found["transcript"]
    found["metadata"] = {} if found["metadata"] is None else found["metadata"]
    return found


def _one(conn: Connection, tenant_id: str, call_id: str) -> dict:
    row = repo.find(conn, tenant_id, call_id)
    if not row:
        raise not_found("Call log not found")
    return _response(row)


def list_calls(engine: Engine, user: User, query: dict) -> tuple[list, dict, dict]:
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_calls(conn, query, user.tenant_id)
    return [_response(row) for row in rows], meta, links


def get_stats(engine: Engine, user: User) -> dict:
    with engine.connect() as conn:
        calls = repo.status_durations(conn, user.tenant_id)
    completed = [seconds for status, seconds in calls if status == "completed"]
    return {
        "totalCalls": len(calls),
        "completedCalls": len(completed),
        "missedCalls": sum(1 for status, _ in calls if status == "missed"),
        # Math.round: halves go up.
        "averageDurationSeconds":
            int(sum(completed) / len(completed) + 0.5) if completed else 0,
    }


def get_call(engine: Engine, user: User, call_id: str) -> dict:
    with engine.connect() as conn:
        return _one(conn, user.tenant_id, call_id)


def create_call(engine: Engine, user: User, body: dict) -> dict:
    def trimmed(key):
        return (body.get(key) or "").strip() or None

    started, ended = body.get("startedAt"), body.get("endedAt")
    values = {
        "tenantId": user.tenant_id,
        "callNumber": f"CALL-{str(int(time.time() * 1000))[-8:]}",
        "direction": body["direction"],
        "status": body.get("status") or "queued",
        "contactName": body["contactName"].strip(),
        "contactPhone": body["contactPhone"].strip(),
        "patientId": body.get("patientId"),
        "patientNumber": trimmed("patientNumber"),
        "agentUserId": user.id,
        "agentName": None,
        "startedAt": iso_dates.local_naive(
            iso_dates.parse(started) if started else dt.datetime.now(dt.UTC)),
        "endedAt": iso_dates.local_naive(iso_dates.parse(ended)) if ended else None,
        "durationSeconds": int(body.get("durationSeconds") or 0),
        "outcome": trimmed("outcome"),
        "notes": trimmed("notes"),
        "recordingUrl": trimmed("recordingUrl"),
        "transcript": json.dumps(body.get("transcript") or []),
        "metadata": json.dumps({**(body.get("metadata") or {}), "source": "tenant_manual"}),
    }
    with engine.begin() as conn:
        call_id = repo.insert(conn, values)
        return _one(conn, user.tenant_id, str(call_id))


def update_notes(engine: Engine, user: User, call_id: str, body: dict) -> dict:
    with engine.begin() as conn:
        call = _one(conn, user.tenant_id, call_id)
        notes, outcome = body["notes"].strip(), call["outcome"]
        if "outcome" in body:
            # A null outcome fails here as it does in NestJS (500).
            outcome = body["outcome"].strip() or None
        if (notes, outcome) == (call["notes"], call["outcome"]):
            return call
        repo.update_notes(conn, user.tenant_id, call_id, notes, outcome)
        return _one(conn, user.tenant_id, call_id)


def _csv(value) -> str:
    value = "" if value is None else str(value)
    return f'"{value.replace(chr(34), chr(34) * 2)}"' if re.search(r'[",\n\r]', value) else value


def export_calls(engine: Engine, user: User) -> dict:
    with engine.connect() as conn:
        rows = repo.export_rows(conn, user.tenant_id)
    lines = [("Call Number", "Direction", "Status", "Contact Name", "Contact Phone",
              "Patient Number", "Agent", "Started At", "Ended At", "Duration Seconds",
              "Outcome", "Notes")]
    lines += [
        (r["callNumber"], r["direction"], r["status"], r["contactName"], r["contactPhone"],
         r["patientNumber"], r["agentName"], _instant(r["startedAt"]), _instant(r["endedAt"]),
         r["durationSeconds"], r["outcome"], r["notes"])
        for r in rows
    ]
    content = "\n".join(",".join(_csv(v) for v in line) for line in lines)
    return {
        "fileName": f"call-center-calls-{dt.datetime.now(dt.UTC):%Y-%m-%d}.csv",
        "contentType": "text/csv",
        "base64": base64.b64encode(content.encode()).decode(),
    }
