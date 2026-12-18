"""Shared by the biomedical packages. Port of biomedical-support.service.ts and the DTO helpers."""

import json
import re
import uuid
from datetime import date, datetime
from uuid import UUID

from fastapi import Request
from sqlalchemy import text
from sqlalchemy.engine import Connection, Engine

from app.core.activity import SENSITIVE
from app.common.guards.auth import User
from app.core.branches import allowed_branch_ids, assert_branch_allowed
from app.core.biomedical_rules import (
    DEFAULT_CATEGORIES, DEFAULT_SETTINGS, format_number)
from app.common.filters.errors import not_found
from app.core.iso8601 import _ISO8601
from app.core.jsnum import number
from app.common.interceptors.response import iso_utc
from app.modules.appointments.repository import appointments_repository as records
NUMBER_PREFIX = {"equipment": "BME", "ticket": "BMT"}
LOOKUP_TABLES = ("bme_categories", "bme_vendors", "hospital_wards", "procedure_rooms",
                 "departments", "branches")
# JavaScript's String.prototype.trim: white space and line terminators.
_JS_SPACE = "\t\n\v\f\r       　﻿" + "".join(
    chr(c) for c in range(0x2000, 0x200B))
NO_VALUE = object()  # a transform that gives undefined: the key is as good as absent


# ── Request values, the way class-transformer hands them to the validator ──

def js_trim(value: str) -> str:
    return value.strip(_JS_SPACE)


def trim(value):
    return js_trim(value) if isinstance(value, str) else value


def empty_to_null(value):
    if not isinstance(value, str):
        return value
    return js_trim(value) or None


def empty_to_undefined(value):
    return NO_VALUE if isinstance(value, str) and not js_trim(value) else value


def upper_or_null(value):
    value = empty_to_null(value)
    return value.upper() if isinstance(value, str) else value


def trim_list(value):
    if not isinstance(value, list):
        return value
    return [v for v in (trim(item) for item in value) if v != ""]


def to_bool(value):
    return value is True or value == "true"


def prepare(body, transforms: dict):
    """Applies each field's transform to the keys the client sent."""
    if not isinstance(body, dict):
        return body
    result = {}
    for key, value in body.items():
        change = transforms.get(key)
        value = change(value) if change else value
        if value is not NO_VALUE:
            result[key] = value
    return result


def query_dict(request: Request) -> dict:
    """The query string as Fastify parses it: a repeated key is a list."""
    found: dict = {}
    for key, value in request.query_params.multi_items():
        found[key] = [*found[key], value] if isinstance(found.get(key), list) else (
            [found[key], value] if key in found else value)
    return found


def date_strict(key: str) -> tuple:
    """@IsDateString({ strict: true }): ISO 8601, and a day that exists."""
    def valid(value) -> bool:
        if not isinstance(value, str) or not _ISO8601.fullmatch(value):
            return False
        ordinal = re.match(r"(\d{4})-?(\d{3})([ T]\.*|$)", value, re.ASCII)
        if ordinal:
            year, day = int(ordinal[1]), int(ordinal[2])
            leap = year % 4 == 0 and year % 100 != 0 or year % 400 == 0
            return day <= (366 if leap else 365)
        found = re.search(r"(\d{4})-?(\d{0,2})-?(\d*)", value, re.ASCII)
        year, month, day = (int(part or 0) for part in found.groups())
        if not (month and day):
            return True
        try:
            return date(year, month, day) is not None
        except ValueError:
            return False

    return ((valid, f"{key} must be a valid ISO 8601 date string"),)


def matches(key: str, pattern: str, message: str) -> tuple:
    """@Matches with its own message; a value that is not text fails it."""
    compiled = re.compile(pattern, re.ASCII)
    return ((lambda v: isinstance(v, str) and bool(compiled.fullmatch(v)), message),)


def uuids_each(key: str, minimum: int, maximum: int) -> tuple:
    """@IsArray @ArrayMinSize @ArrayMaxSize @IsUUID('all', { each: true }), bottom-up."""
    from app.common.guards.auth import is_uuid

    def every(value):
        return all(isinstance(v, str) and is_uuid(v) for v in (value if isinstance(value, list) else [value]))

    return (
        (every, f"each value in {key} must be a UUID"),
        (lambda v: isinstance(v, list) and len(v) <= maximum,
         f"{key} must contain no more than {maximum} elements"),
        (lambda v: isinstance(v, list) and len(v) >= minimum,
         f"{key} must contain at least {minimum} elements"),
        (lambda v: isinstance(v, list), f"{key} must be an array"),
    )


# ── Values in responses ──

def money(value):
    """Number(numeric column)."""
    return None if value is None else number(value)


def js_string(value) -> str:
    """String(number) for a JSON number."""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def iso(value):
    return iso_utc(value) if value else None


def fetch(conn: Connection, sql: str, **params) -> list[dict]:
    """Rows as dicts with every uuid as text."""
    return [{k: str(v) if isinstance(v, UUID) else v for k, v in row.items()}
            for row in conn.execute(text(sql), params).mappings()]


def fetch_one(conn: Connection, sql: str, **params) -> dict | None:
    rows = fetch(conn, sql, **params)
    return rows[0] if rows else None


def time_zone(conn: Connection, tenant_id: str) -> str:
    row = fetch_one(conn, 'SELECT timezone FROM branding_settings WHERE "tenantId" = :t'
                          ' AND "deletedAt" IS NULL LIMIT 1', t=tenant_id)
    return (row and row["timezone"]) or records.DEFAULT_TIME_ZONE


def today(conn: Connection, tenant_id: str) -> str:
    return records.zoned_now(time_zone(conn, tenant_id))[0]


# ── Branches, settings, numbers, lookups ──

def branch_ids(conn: Connection, request: Request, user: User, branch_id=None) -> list[str]:
    return allowed_branch_ids(conn, user, request.headers.get("x-active-branch-id"), branch_id)


def assert_branch(conn: Connection, user: User, branch_id: str) -> None:
    assert_branch_allowed(conn, user, branch_id)


EQUIPMENT_SELECT = (
    'SELECT e.id, e."tenantId", e."branchId", e."assetCode", e.name, e."categoryId", e.make,'
    ' e.model, e."serialNumber", e."departmentId", e."wardId", e."roomId", e."locationNote",'
    ' e.criticality, e.status, e."purchaseDate"::text AS "purchaseDate",'
    ' e."purchaseCost"::text AS "purchaseCost", e."installationDate"::text AS "installationDate",'
    ' e."supplierVendorId", e."procedureAssetId", e.notes, e."condemnedAt", e."condemnReason",'
    ' e."createdByUserId", e."createdAt", e."updatedAt" FROM bme_equipment e')


def find_equipment(conn: Connection, request: Request, user: User, equipment_id: str) -> dict:
    """One register item inside the user's branches; 404 otherwise."""
    row = fetch_one(conn, f'{EQUIPMENT_SELECT} WHERE e.id = :id AND e."tenantId" = :t'
                          ' AND e."deletedAt" IS NULL', id=equipment_id, t=user.tenant_id)
    if not row:
        raise not_found("Equipment not found")
    if row["branchId"] not in branch_ids(conn, request, user):
        raise not_found("Equipment not found")
    return row


def settings(conn: Connection, tenant_id: str) -> dict:
    """The clinic's settings row, made with defaults the first time."""
    conn.execute(text(
        'INSERT INTO bme_settings ("tenantId", "expiryAlertDays", "pmDueSoonDays", "updatedAt")'
        " VALUES (:t, :expiry, :soon, (now() AT TIME ZONE 'UTC'))"
        ' ON CONFLICT ("tenantId") DO NOTHING'),
        {"t": tenant_id, "expiry": DEFAULT_SETTINGS["expiryAlertDays"],
         "soon": DEFAULT_SETTINGS["pmDueSoonDays"]})
    return fetch_one(conn, 'SELECT "expiryAlertDays", "pmDueSoonDays" FROM bme_settings'
                           ' WHERE "tenantId" = :t', t=tenant_id)


def ensure_default_categories(engine: Engine, tenant_id: str) -> None:
    """A clinic that never had a category gets the starter list once, deleted ones counted."""
    count = 'SELECT count(*) FROM bme_categories WHERE "tenantId" = :t'
    with engine.connect() as conn:
        if conn.execute(text(count), {"t": tenant_id}).scalar_one() > 0:
            return
    with engine.begin() as conn:
        conn.execute(text("SELECT pg_advisory_xact_lock(hashtext(:key))"),
                     {"key": f"bme-categories:{tenant_id}"})
        if conn.execute(text(count), {"t": tenant_id}).scalar_one() > 0:
            return
        for name, pm_days, calibration_days in DEFAULT_CATEGORIES:
            conn.execute(text(
                'INSERT INTO bme_categories ("tenantId", name, description, "pmIntervalDays",'
                ' "calibrationIntervalDays", "isActive") VALUES (:t, :name, NULL, :pm, :cal, true)'),
                {"t": tenant_id, "name": name, "pm": pm_days, "cal": calibration_days})


def next_number(conn: Connection, tenant_id: str, kind: str) -> str:
    """Next running number, safe under concurrent requests."""
    last = conn.execute(text(
        'INSERT INTO bme_counters ("tenantId", "kind", "lastValue") VALUES (:t, :kind, 1)'
        ' ON CONFLICT ("tenantId", "kind") DO UPDATE SET "lastValue" = bme_counters."lastValue" + 1'
        ' RETURNING "lastValue"'), {"t": tenant_id, "kind": kind}).scalar_one()
    return format_number(NUMBER_PREFIX[kind], int(last))


def assert_file(conn: Connection, tenant_id: str, file_id) -> None:
    """An attached file must be one of this clinic's own uploads."""
    if not file_id:
        return
    found = conn.execute(text('SELECT 1 FROM file_manager_files WHERE id = :id AND "tenantId" = :t'
                              ' AND "deletedAt" IS NULL'), {"id": file_id, "t": tenant_id}).first()
    if not found:
        raise not_found("Attached file not found")


def lookup(conn: Connection, table: str, ids) -> dict:
    """Names for ids from one table with a `name` column."""
    assert table in LOOKUP_TABLES
    unique = list(dict.fromkeys(str(i) for i in ids if i))
    if not unique:
        return {}
    return {str(row["id"]): row["name"] for row in fetch(
        conn, f'SELECT id, name FROM "{table}" WHERE id = ANY(CAST(:ids AS uuid[]))', ids=unique)}


def audit(conn: Connection, request: Request, user: User, action: str, entity_type: str,
          entity_id: str, old, new) -> None:
    # The clinic's snapshots are JSON text already, so their dates stay readable (the shared
    # journal helper would blank them); other keys are masked the same way.
    conn.execute(
        text('INSERT INTO activity_logs ("tenantId", "actorUserId", "actorNamespace", action,'
             ' "entityType", "entityId", "oldData", "newData", "requestId", ip, "userAgent")'
             " VALUES (:tenant, :user, :namespace, :action, :type, :entity,"
             " CAST(:old AS jsonb), CAST(:new AS jsonb), :request_id, :ip, :agent)"),
        {"tenant": user.tenant_id, "user": user.id,
         "namespace": {"ADMIN": "admin", "PATIENT": "patient"}.get(user.type, "tenant"),
         "action": action, "type": entity_type, "entity": str(entity_id),
         "old": None if old is None else json.dumps(_snapshot(old)),
         "new": None if new is None else json.dumps(_snapshot(new)),
         "request_id": request.headers.get("x-request-id") or str(uuid.uuid4()),
         "ip": request.client.host if request.client else None,
         "agent": request.headers.get("user-agent")})


def _snapshot(value):
    """What JSON.stringify makes of a row: dates become ISO text; secrets are masked."""
    if isinstance(value, dict):
        return {k: "[REDACTED]" if k in SENSITIVE else _snapshot(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_snapshot(v) for v in value]
    if isinstance(value, datetime):
        return iso(value)
    return value


# ── Permissions ──

EQUIPMENT_READ = "tenant:biomedical.equipment:read"
EQUIPMENT_MANAGE = "tenant:biomedical.equipment:manage"
MAINTENANCE_MANAGE = "tenant:biomedical.maintenance:manage"
TICKET_CREATE = "tenant:biomedical.ticket:create"
TICKET_MANAGE = "tenant:biomedical.ticket:manage"
REPORTS_READ = "tenant:biomedical.reports:read"
VIEW_PERMISSIONS = (EQUIPMENT_READ, EQUIPMENT_MANAGE, MAINTENANCE_MANAGE, TICKET_MANAGE,
                    REPORTS_READ)
TICKET_VIEW_PERMISSIONS = (TICKET_CREATE, TICKET_MANAGE, EQUIPMENT_READ)
REPORT_VIEW_PERMISSIONS = (REPORTS_READ, TICKET_MANAGE, MAINTENANCE_MANAGE)
ALERT_RECIPIENT_PERMISSIONS = (MAINTENANCE_MANAGE, TICKET_MANAGE)


def is_unique_violation(error) -> bool:
    return getattr(getattr(error, "orig", None), "pgcode", None) == "23505"
