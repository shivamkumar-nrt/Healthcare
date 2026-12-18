"""settings/calling: Zoom / Google Meet credentials and teleconsultation meetings.

The meeting functions at the end are for the appointment module to call.
"""

import json
import logging
from urllib.parse import quote

import httpx

from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request, not_found
from app.common.interceptors.response import iso_utc
from app.modules.settings.dto.calling import FIELDS
from app.modules.settings.entity.calling import SECRETS, TABLE, TRIMMED
from app.modules.settings.repository import base as store
from app.modules.settings.repository import calling as repo
from app.modules.settings.service import base

logger = logging.getLogger("klinivate")


def settings_row(conn, tenant_id: str):
    return store.get_or_create(
        conn, TABLE, tenant_id, callingEnabled=False, defaultProvider="zoom", zoomEnabled=False,
        zoomAccountId="", zoomClientId="", zoomClientSecret="", googleMeetEnabled=False,
        googleClientId="", googleClientSecret="", googleRefreshToken="",
        googleCalendarId="primary")


def response(row) -> dict:
    return {
        "id": str(row["id"]),
        "callingEnabled": row["callingEnabled"],
        "defaultProvider": row["defaultProvider"],
        "zoomEnabled": row["zoomEnabled"],
        "zoomAccountId": row["zoomAccountId"],
        "zoomClientId": row["zoomClientId"],
        "zoomClientSecretConfigured": bool(row["zoomClientSecret"]),
        "googleMeetEnabled": row["googleMeetEnabled"],
        "googleClientId": row["googleClientId"],
        "googleClientSecretConfigured": bool(row["googleClientSecret"]),
        "googleRefreshTokenConfigured": bool(row["googleRefreshToken"]),
        "googleCalendarId": row["googleCalendarId"],
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def _assert_configured(values) -> None:
    if values.get("defaultProvider") == "zoom":
        if not values.get("zoomEnabled"):
            raise bad_request("Zoom calling is disabled.")
        if not all(values.get(k) for k in ("zoomAccountId", "zoomClientId", "zoomClientSecret")):
            raise bad_request("Zoom credentials are not configured.")
        return
    if not values.get("googleMeetEnabled"):
        raise bad_request("Google Meet calling is disabled.")
    if not all(values.get(k) for k in ("googleClientId", "googleClientSecret",
                                       "googleRefreshToken", "googleCalendarId")):
        raise bad_request("Google Meet credentials are not configured.")


def _tenant_settings(engine, user: User, admin_key: str, tenant_key: str):
    with engine.begin() as conn:
        base.assert_own(conn, user, admin_key, tenant_key)
        if user.type == "ADMIN":
            raise bad_request(
                "Calling settings are tenant-scoped. Open a tenant workspace to manage them.")
        if not user.tenant_id:
            raise bad_request("Tenant context is required.")
        return settings_row(conn, user.tenant_id)


def update(engine, user: User, dto: dict) -> dict:
    row = _tenant_settings(engine, user, "admin:setting:update",
                           "tenant:settings.integrations:update")
    changes = dict(dto)
    for key in TRIMMED:
        if changes.get(key) is not None:
            changes[key] = changes[key].strip()
    kept = [key for key in SECRETS if changes.get(key) == ""]
    for key in kept:
        del changes[key]
    # NestJS assigns the whole DTO instance over the row: a field that was not sent is
    # missing both for this check and from the reply.
    _assert_configured({**{key: row[key] for key in kept}, **changes})
    with engine.begin() as conn:
        full = response(store.save_row(conn, TABLE, row, changes))
    for key in FIELDS:
        if key in changes or key in kept:
            continue
        if key in SECRETS:
            full[SECRETS[key]] = False
        else:
            del full[key]
    return full


def _token(url: str, failure: str, incomplete: str, **request) -> str:
    answer = httpx.post(url, timeout=30, **request)
    if not answer.is_success:
        raise RuntimeError(failure)
    token = answer.json().get("access_token")
    if not token:
        raise RuntimeError(incomplete)
    return token


def _zoom_token(settings) -> str:
    return _token(
        "https://zoom.us/oauth/token", "Zoom token request failed.",
        "Zoom token response was incomplete.",
        params={"grant_type": "account_credentials", "account_id": settings["zoomAccountId"]},
        auth=(settings["zoomClientId"], settings["zoomClientSecret"]))


def _google_token(settings) -> str:
    return _token(
        "https://oauth2.googleapis.com/token", "Google token request failed.",
        "Google token response was incomplete.",
        data={"client_id": settings["googleClientId"],
              "client_secret": settings["googleClientSecret"],
              "refresh_token": settings["googleRefreshToken"], "grant_type": "refresh_token"})


def test_connection(engine, user: User) -> dict:
    row = _tenant_settings(engine, user, "admin:setting:read",
                           "tenant:settings.integrations:read")
    _assert_configured(row)
    (_zoom_token if row["defaultProvider"] == "zoom" else _google_token)(row)
    return {"ok": True, "provider": row["defaultProvider"]}


# -- appointment meetings ----------------------------------------------------------------

def meeting_response(row) -> dict:
    return {key: row[key] for key in ("provider", "status", "joinUrl", "failureReason")} | {
        "id": str(row["id"]), "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"])}


def meeting_for_appointment(engine, appointment_id, tenant_id):
    with engine.connect() as conn:
        row = repo.find_meeting(conn, appointment_id, tenant_id)
    return meeting_response(row) if row else None


def _store_meeting(engine, existing, appointment_id, tenant_id, values: dict):
    with engine.begin() as conn:
        row = existing or repo.find_meeting(conn, appointment_id, tenant_id)
        if row:
            return store.save_row(conn, "appointment_meetings", row, values)
        return store.insert_row(conn, "appointment_meetings", {
            "tenantId": tenant_id, "appointmentId": appointment_id, **values})


def _clock(value) -> str:
    parts = (str(value).split(":") + ["00", "00"])[:3]
    return ":".join(part.rjust(2, "0") for part in parts)


def _create_zoom(settings, appointment) -> tuple[str, str]:
    token = _zoom_token(settings)
    start, end = _clock(appointment["startTime"]), _clock(appointment["endTime"])
    minutes = [int(t[:2]) * 60 + int(t[3:5]) for t in (start, end)]
    answer = httpx.post(
        "https://api.zoom.us/v2/users/me/meetings", timeout=30,
        headers={"Authorization": f"Bearer {token}"},
        json={"topic": "Klinivate Teleconsultation", "type": 2,
              "start_time": f"{appointment['appointmentDate']}T{start}",
              "duration": max(minutes[1] - minutes[0], 15),
              "settings": {"join_before_host": False, "waiting_room": True}})
    if not answer.is_success:
        raise RuntimeError("Zoom meeting creation failed.")
    data = answer.json()
    if not data.get("id") or not data.get("join_url"):
        raise RuntimeError("Zoom meeting response was incomplete.")
    return str(data["id"]), data["join_url"]


def _create_google(settings, appointment) -> tuple[str, str]:
    token = _google_token(settings)
    day = appointment["appointmentDate"]
    answer = httpx.post(
        "https://www.googleapis.com/calendar/v3/calendars/"
        f"{quote(settings['googleCalendarId'], safe='')}/events?conferenceDataVersion=1",
        timeout=30, headers={"Authorization": f"Bearer {token}"},
        content=json.dumps({
            "summary": "Klinivate Teleconsultation",
            "start": {"dateTime": f"{day}T{_clock(appointment['startTime'])}"},
            "end": {"dateTime": f"{day}T{_clock(appointment['endTime'])}"},
            "conferenceData": {"createRequest": {
                "requestId": f"klinivate-{appointment['id']}",
                "conferenceSolutionKey": {"type": "hangoutsMeet"}}}}))
    if not answer.is_success:
        raise RuntimeError("Google Meet event creation failed.")
    data = answer.json()
    if not data.get("id") or not data.get("hangoutLink"):
        raise RuntimeError("Google Meet response was incomplete.")
    return data["id"], data["hangoutLink"]


def ensure_meeting(engine, appointment_id, tenant_id):
    """ensureMeetingForPaidAppointment: the meeting row, or None for a visit without one."""
    with engine.begin() as conn:
        appointment = repo.find_appointment(conn, appointment_id, tenant_id)
        if not appointment or appointment["visitType"] != "Teleconsultation":
            return None
        existing = repo.find_meeting(conn, appointment_id, tenant_id)
        if existing and existing["status"] == "created" and existing["joinUrl"]:
            return existing
        settings = settings_row(conn, tenant_id)
    provider = settings["defaultProvider"]
    failed = {"provider": provider, "providerMeetingId": None, "joinUrl": None,
              "status": "failed"}
    if not settings["callingEnabled"]:
        return _store_meeting(engine, existing, appointment_id, tenant_id,
                              failed | {"failureReason": "Calling integration is disabled."})
    meeting = _store_meeting(engine, existing, appointment_id, tenant_id,
                             {"provider": provider, "status": "pending", "failureReason": None})
    try:
        _assert_configured(settings)
        create = _create_zoom if provider == "zoom" else _create_google
        meeting_id, url = create(settings, appointment)
        return _store_meeting(engine, meeting, appointment_id, tenant_id, {
            "providerMeetingId": meeting_id, "joinUrl": url, "status": "created",
            "failureReason": None})
    except (ApiError, RuntimeError, httpx.HTTPError, ValueError) as error:
        reason = str(error) or "Meeting provider request failed."
        logger.warning("Meeting creation failed for appointment %s", appointment_id)
        return _store_meeting(engine, meeting, appointment_id, tenant_id,
                              failed | {"failureReason": reason})


def retry_meeting(engine, user: User, appointment_id: str) -> dict:
    with engine.connect() as conn:
        base.assert_own(conn, user, "tenant:opd.appointment:booking",
                        "tenant:opd.appointment:booking")
        if not user.tenant_id:
            raise bad_request("Tenant context is required.")
        found = repo.appointment_exists(conn, appointment_id, user.tenant_id)
    if not found:
        raise not_found("Appointment not found")
    meeting = ensure_meeting(engine, appointment_id, user.tenant_id)
    if not meeting:
        raise bad_request("Meeting links can only be generated for video appointments.")
    return meeting_response(meeting)




def get_calling(engine, user: User) -> dict:
    return response(_tenant_settings(engine, user, "admin:setting:read",
                                     "tenant:settings.integrations:read"))
