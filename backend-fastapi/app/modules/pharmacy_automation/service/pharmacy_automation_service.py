"""Pharmacy automation business logic: job-run listing and system activity logging."""

import json

from sqlalchemy.engine import Connection

from app.core.activity import mask
from app.modules.pharmacy_automation.repository import pharmacy_automation_repository as repo
from app.modules.pharmacy_automation.entity.pharmacy_automation_entity import HOURS, JOBS, REQUEST_ID, SYSTEM_ACTOR


def job_runs(conn: Connection, tenant_id: str) -> list[dict]:
    runs = {r["job"]: r for r in repo.job_runs_for_tenant(conn, tenant_id)}
    return [{"job": job, "hour": HOURS[job],
             "lastRunOn": str(runs[job]["lastRunOn"])[:10] if job in runs else None,
             "lastRunSucceeded": runs[job]["lastRunSucceeded"] if job in runs else None,
             "lastRunNote": runs[job]["lastRunNote"] if job in runs else None,
             "lastRunAffected": runs[job]["lastRunAffected"] if job in runs else None}
            for job in JOBS]


def log_system(conn: Connection, tenant: str, action: str, entity_type: str, entity_id: str,
               new) -> None:
    """Activity-log row written under the system actor (see entity.SYSTEM_ACTOR)."""
    repo.insert_system_activity(conn, {
        "t": tenant, "u": SYSTEM_ACTOR, "a": action, "et": entity_type, "ei": entity_id,
        "n": None if new is None else json.dumps(mask(new)), "r": REQUEST_ID})
