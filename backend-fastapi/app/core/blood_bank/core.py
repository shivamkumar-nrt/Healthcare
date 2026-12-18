"""Port of blood-bank-core.service.ts: settings, tenant-scoped asserts, row locks,
the one place a component changes status, lifecycle events and the audit trail.

Every function takes the caller's connection and so joins that transaction
(`with engine.begin() as conn:` is BloodBankCoreService.runTransaction).
"""

import secrets
from dataclasses import dataclass
from datetime import datetime

from fastapi import Request
from sqlalchemy.engine import Connection

from app.core import audit as activity_log
from app.common.guards.auth import User
from app.core.blood_bank import db
from app.core.blood_bank.constants import DEFAULT_SETTINGS
from app.core.blood_bank.state_machine import assert_component_transition
from app.common.filters.errors import ApiError, bad_request, not_found
from app.common.guards.permissions import assert_permission


@dataclass(frozen=True)
class Ctx:
    """TenantRequestContext. `user_type` None records the SYSTEM audit namespace."""

    user_id: str
    tenant_id: str
    user_type: str | None = "TENANT"
    request_id: str | None = None
    ip: str | None = None
    user_agent: str | None = None


def context(request: Request, user: User) -> Ctx:
    return Ctx(user.id, user.tenant_id, user.type, request.headers.get("x-request-id"),
               request.client.host if request.client else None,
               request.headers.get("user-agent"))


def _journal(value):
    """NestJS's masking walks a Date as an empty object."""
    if isinstance(value, dict):
        return {k: _journal(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_journal(v) for v in value]
    return {} if isinstance(value, datetime) else value


def audit(conn: Connection, ctx: Ctx, action: str, entity_type: str, entity_id: str,
          old: dict | None, new: dict | None) -> None:
    """`action` is an ActivityAction name: CREATE, UPDATE, DELETE, STATUS_CHANGE, VIEW ..."""
    activity_log.record(
        conn, activity_log.AuditContext(ctx.request_id, ctx.ip, ctx.user_agent),
        tenant_id=ctx.tenant_id, actor_id=ctx.user_id, actor_type=ctx.user_type, action=action,
        entity_type=entity_type, entity_id=entity_id,
        old=None if old is None else _journal(old), new=None if new is None else _journal(new))


def record_event(conn: Connection, tenant_id: str, *, unit_id: str, event_type: str,
                 actor_user_id: str | None, component_id: str | None = None,
                 from_status: str | None = None, to_status: str | None = None,
                 ref_type: str | None = None, ref_id: str | None = None,
                 data: dict | None = None, occurred_at: datetime | None = None) -> None:
    db.insert(conn, "blood_bank_unit_events", {
        "tenantId": tenant_id, "unitId": unit_id, "componentId": component_id,
        "eventType": event_type, "fromStatus": from_status, "toStatus": to_status,
        "actorUserId": actor_user_id, "refType": ref_type, "refId": ref_id,
        "data": data or {}, "occurredAt": occurred_at or db.now(),
    })


def get_settings(conn: Connection, tenant_id: str) -> dict:
    found = db.find_one(conn, "blood_bank_settings", tenant_id)
    return {**DEFAULT_SETTINGS, **((found or {}).get("values") or {})}


def new_qr_token() -> str:
    """Opaque, unguessable lookup key for a QR code. Carries no data."""
    return secrets.token_urlsafe(24)


def has_permission(conn: Connection, user_id: str, user_type: str, tenant_id: str,
                   key: str) -> bool:
    """For data-level decisions the route guard cannot make."""
    try:
        assert_permission(conn, user_id, user_type, key, tenant_id)
        return True
    except (ApiError, KeyError):
        return False


def _required(found: dict | None, message: str) -> dict:
    if not found:
        raise not_found(message)
    return found


def assert_blood_bank(conn: Connection, tenant_id: str, bank_id: str, *,
                      require_active: bool = False) -> dict:
    bank = _required(db.find_one(conn, "blood_banks", tenant_id, id=bank_id),
                     "Blood bank not found")
    if require_active and bank["status"] != "ACTIVE":
        raise ApiError(409, "Blood bank is inactive")
    return bank


def assert_patient_in_tenant(conn: Connection, tenant_id: str, patient_id: str) -> dict:
    link = db.find_one(conn, "patient_tenant_links", tenant_id, patientId=patient_id)
    patient = link and db.row(
        conn, 'SELECT * FROM patients WHERE id = :id AND "deletedAt" IS NULL', id=patient_id)
    if not patient:
        raise bad_request("Patient is not available for this tenant")
    return patient


def require_master(conn: Connection, tenant_id: str, master_type: str, code: str) -> dict:
    """A configured master row, which must exist and be active."""
    master = db.find_one(conn, "blood_bank_masters", tenant_id, type=master_type, code=code)
    if not master or not master["isActive"]:
        raise bad_request(f'{master_type} "{code}" is not configured or is inactive')
    return master


def lock_component(conn: Connection, tenant_id: str, component_id: str) -> dict:
    return _required(db.find_one(conn, "blood_bank_components", tenant_id, lock=True,
                                 id=component_id), "Blood component not found")


def lock_unit(conn: Connection, tenant_id: str, unit_id: str) -> dict:
    return _required(db.find_one(conn, "blood_bank_units", tenant_id, lock=True, id=unit_id),
                     "Blood unit not found")


def move_component(conn: Connection, ctx: Ctx, component: dict, to: str, *, event_type: str,
                   ref_type: str | None = None, ref_id: str | None = None,
                   reason: str | None = None, data: dict | None = None,
                   patch: dict | None = None) -> dict:
    """The only place a component's status changes. `component` must have been read with
    `lock_component` in this transaction. `patch` is written in the same update.
    Returns the saved row."""
    source = component["status"]
    assert_component_transition(source, to)
    saved = db.update(conn, "blood_bank_components", component,
                      {"status": to, **(patch or {}), "updatedByUserId": ctx.user_id})
    record_event(conn, ctx.tenant_id, unit_id=component["unitId"], component_id=component["id"],
                 event_type=event_type, actor_user_id=ctx.user_id, from_status=source,
                 to_status=to, ref_type=ref_type, ref_id=ref_id,
                 data={**(data or {}), "reason": reason})
    audit(conn, ctx, "STATUS_CHANGE", "blood_bank_component", component["id"],
          {"status": source}, {"status": to, "reason": reason})
    return saved
