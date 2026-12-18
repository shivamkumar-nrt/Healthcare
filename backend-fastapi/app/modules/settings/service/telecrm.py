"""settings/telecrm: the lead-push integration and the pushes other modules make."""

import logging
import re
import time
from datetime import datetime
from urllib.parse import quote

import httpx

from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request
from app.core.jsnum import local_iso
from app.common.interceptors.response import iso_utc
from app.modules.settings.entity.telecrm import DEFAULT_SCOPES, SCOPES, TABLE
from app.modules.settings.repository import base as store
from app.modules.settings.service import base

logger = logging.getLogger("klinivate")


def settings_row(conn, tenant_id: str):
    return store.get_or_create(
        conn, TABLE, tenant_id, enabled=False, dataScopes=DEFAULT_SCOPES, enterpriseId="",
        asyncAccessToken="", leadIdentifierApiName="phone", sourceFieldApiName="contact_source",
        sourceFieldValue="Klinivate Website")


def response(row) -> dict:
    return {
        "id": str(row["id"]),
        "enabled": row["enabled"],
        "dataScopes": {**DEFAULT_SCOPES, **(row["dataScopes"] or {})},
        "enterpriseId": row["enterpriseId"],
        "asyncAccessTokenConfigured": bool(row["asyncAccessToken"]),
        **{key: row[key] for key in ("leadIdentifierApiName", "sourceFieldApiName",
                                     "sourceFieldValue", "lastTestStatus", "lastSyncStatus",
                                     "lastSyncError")},
        "lastTestedAt": local_iso(row["lastTestedAt"]),
        "lastSyncedAt": local_iso(row["lastSyncedAt"]),
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def _scopes(sent) -> dict:
    """normalizeDataScopes: only a true turns one on; website forms default on."""
    sent = sent if isinstance(sent, dict) else {}
    result = {scope: sent.get(scope) is True for scope in SCOPES}
    if "websiteFormData" not in sent:
        result["websiteFormData"] = True
    return result


def _assert_configured(values, force: bool = False) -> None:
    if not values["enabled"] and not force:
        return
    # NestJS calls trim() on whatever the row now holds, so a null fails.
    if not values["enterpriseId"].strip():
        raise bad_request("TeleCRM enterprise ID is required.")
    if not values["asyncAccessToken"].strip():
        raise bad_request("TeleCRM async token is required.")
    if not values["leadIdentifierApiName"].strip():
        raise bad_request("TeleCRM lead identifier API name is required.")


def _current(engine, user: User, admin_key: str, tenant_key: str):
    with engine.begin() as conn:
        base.assert_own(conn, user, admin_key, tenant_key)
        if user.type == "ADMIN":
            raise bad_request(
                "TeleCRM settings are tenant-scoped. Open a tenant workspace to manage them.")
        return settings_row(conn, user.tenant_id)


def update(engine, user: User, dto: dict) -> dict:
    row = _current(engine, user, "admin:setting:update", "tenant:settings.integrations:update")
    changes = {}
    if "enabled" in dto:
        changes["enabled"] = dto["enabled"]
    if "dataScopes" in dto:
        changes["dataScopes"] = _scopes(dto["dataScopes"])
    if "enterpriseId" in dto:
        changes["enterpriseId"] = dto["enterpriseId"].strip()
    if "asyncAccessToken" in dto and dto["asyncAccessToken"].strip():
        changes["asyncAccessToken"] = dto["asyncAccessToken"].strip()
    if "leadIdentifierApiName" in dto:
        changes["leadIdentifierApiName"] = dto["leadIdentifierApiName"].strip() or "phone"
    if "sourceFieldApiName" in dto:
        changes["sourceFieldApiName"] = dto["sourceFieldApiName"].strip() or None
    if "sourceFieldValue" in dto:
        changes["sourceFieldValue"] = dto["sourceFieldValue"].strip() or "Klinivate Website"
    _assert_configured({**row, **changes})
    with engine.begin() as conn:
        return response(store.save_row(conn, TABLE, row, changes))


def _push(settings, fields: dict) -> tuple[str, str | None]:
    """One async lead update; (status, error)."""
    try:
        answer = httpx.post(
            "https://next.telecrm.in/autoupdate/enterprise/"
            f"{quote(settings['enterpriseId'].strip(), safe='')}/autoupdatelead",
            timeout=30, headers={"Authorization": f"Bearer {settings['asyncAccessToken']}"},
            json={"fields": fields})
    except (httpx.HTTPError, httpx.InvalidURL, ValueError):
        logger.warning("TeleCRM push failed for tenant %s", settings["tenantId"])
        return "failed_request", "TeleCRM request failed."
    if answer.status_code == 401:
        return "failed_auth", "TeleCRM rejected the async token."
    if answer.status_code == 429:
        return "rate_limited", "TeleCRM rate limit exceeded."
    if not answer.is_success:
        return "failed_request", "TeleCRM request failed."
    try:
        status = str(answer.json().get("status") or "").strip().lower()
    except (ValueError, AttributeError):
        status = ""
    if status and status not in ("queued", "created", "updated"):
        return "failed_request", "TeleCRM returned an unexpected response."
    return "queued", None


def test_connection(engine, user: User) -> dict:
    row = _current(engine, user, "admin:setting:update", "tenant:settings.integrations:update")
    _assert_configured(row, force=True)
    name = row["leadIdentifierApiName"]
    value = ("klinivate-connection-test@example.invalid" if name == "email" else
             "910000000000" if name == "phone" else
             f"klinivate_connection_test_{int(time.time() * 1000)}")
    fields = {name: value}
    if row["sourceFieldApiName"]:
        fields[row["sourceFieldApiName"]] = "Klinivate Connection Test"
    status, error = _push(row, fields)
    with engine.begin() as conn:
        store.save_row(conn, TABLE, row, {
            "lastTestStatus": status, "lastSyncError": error, "lastTestedAt": datetime.now()})
    if status != "queued":
        raise bad_request(error or "TeleCRM test failed.")
    return {"ok": True, "status": status}


# -- pushes made by other modules --------------------------------------------------------

def _result(status: str, error: str | None = None) -> dict:
    return {"status": status, "error": error,
            "queuedAt": datetime.now() if status == "queued" else None}


def _assign(fields: dict, name: str | None, value: str | None) -> None:
    name, value = (name or "").strip(), (value or "").strip()
    if name and value:
        fields[name] = value


def _digits(value: str) -> str:
    return re.sub(r"[^0-9]", "", value)


def _ready(engine, tenant_id: str, scope: str):
    """(settings, None) when the push may go ahead, else (None, the result to return)."""
    with engine.connect() as conn:
        row = store.find_row(conn, TABLE, tenant_id)
    if not row or not row["enabled"] or not _scopes(row["dataScopes"])[scope]:
        return None, _result("not_configured")
    try:
        _assert_configured(row, force=True)
    except ApiError as error:
        return None, _result("failed_request", str(error))
    return row, None


def _send(engine, row, fields: dict) -> dict:
    status, error = _push(row, fields)
    with engine.begin() as conn:
        store.save_row(conn, TABLE, row, {
            "lastSyncStatus": status, "lastSyncError": error, "lastSyncedAt": datetime.now()})
    return _result(status, error)


def _finish_fields(fields: dict, row, category: str, note: str) -> dict:
    source = row["sourceFieldValue"].strip()
    _assign(fields, row["sourceFieldApiName"], source)
    for key, value in (("source", source), ("category", category), ("notes", note)):
        _assign(fields, key, value)
    return fields


def push_pharmacy_follow_up(engine, tenant_id: str, name: str, phone: str | None,
                            category: str, note: str) -> dict:
    row, refused = _ready(engine, tenant_id, "pharmacyFollowUps")
    phone = (phone or "").strip()
    if not phone and (row or refused["status"] != "not_configured"):
        return _result("failed_request", "No contact number to raise a call task against.")
    if refused:
        return refused
    identifier = row["leadIdentifierApiName"]
    fields: dict = {}
    _assign(fields, identifier, _digits(phone) if identifier == "phone" else phone)
    if identifier != "phone":
        _assign(fields, "phone", _digits(phone))
    _assign(fields, "name", name)
    return _send(engine, row, _finish_fields(fields, row, category, note))


def push_website_enquiry(engine, tenant_id: str, enquiry_id: str, contact: dict) -> dict:
    """`contact` holds name, email, phone (optional), subject and message."""
    row, refused = _ready(engine, tenant_id, "websiteFormData")
    if refused:
        return refused
    identifier = row["leadIdentifierApiName"]
    phone = (contact.get("phone") or "").strip()
    if identifier == "email":
        value = contact["email"].strip()
    elif identifier == "phone":
        if not phone:
            return _result("failed_request", "Phone is required for TeleCRM sync.")
        value = _digits(phone)
    else:
        value = f"klinivate-enquiry-{enquiry_id}"
    fields: dict = {}
    _assign(fields, identifier, value)
    _assign(fields, "name", contact["name"])
    _assign(fields, "email", contact["email"])
    if phone and identifier != "phone":
        _assign(fields, "phone", _digits(phone))
    return _send(engine, row, _finish_fields(fields, row, contact["subject"], contact["message"]))




def get_telecrm(engine, user: User) -> dict:
    return response(_current(engine, user, "admin:setting:read",
                             "tenant:settings.integrations:read"))
