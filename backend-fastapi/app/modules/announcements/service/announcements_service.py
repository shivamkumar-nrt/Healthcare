"""Announcements of one tenant, and the platform broadcast to many."""

from datetime import datetime, timedelta

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.core import staff_notice
from app.core.activity import log_activity
from app.core.cross_tenant_audit import write_log
from app.common.guards.auth import User
from app.common.filters.errors import bad_request, forbidden, not_found
from app.core.jsdate import parse, to_local
from app.core.jsnum import local_iso
from app.common.guards.permissions import assert_permission
from app.common.interceptors.response import iso_utc
from app.modules.announcements.repository import announcements_repository as repo
from app.modules.announcements.entity.announcements_entity import COLUMNS, EVENTS, JOURNAL_DATES


def _response(row) -> dict:
    roles = row["targetRoleIds"]
    return {
        "id": str(row["id"]), "title": row["title"], "message": row["message"],
        "type": row["type"], "status": row["status"], "audience": row["audience"],
        "targetRoleIds": None if roles is None else [str(v) for v in roles],
        "startAt": local_iso(row["startAt"]), "endAt": local_iso(row["endAt"]),
        "isPriority": row["isPriority"], "showOnLogin": row["showOnLogin"],
        "allowDismiss": row["allowDismiss"], "viewsCount": row["viewsCount"],
        "createdAt": iso_utc(row["createdAt"]), "updatedAt": iso_utc(row["updatedAt"]),
    }


def _journal(data: dict | None) -> dict | None:
    return None if data is None else {**data, **{key: {} for key in JOURNAL_DATES}}


def _assert_permission(conn: Connection, user: User, action: str, scoped: bool = True) -> None:
    namespace = "admin" if user.type == "ADMIN" else "tenant"
    assert_permission(conn, user.id, user.type, f"{namespace}:announcement:{action}",
                      user.tenant_id)
    if scoped and not user.tenant_id:
        raise forbidden("Authenticated user does not have tenant scope.")


def _find(conn: Connection, tenant_id, announcement_id: str):
    row = repo.find(conn, tenant_id, announcement_id)
    if not row:
        raise not_found("Announcement not found")
    return row


def list_announcements(engine: Engine, user: User, query: dict):
    with engine.connect() as conn:
        _assert_permission(conn, user, "read")
        rows, meta, links = repo.paginate_announcements(conn, query, user.tenant_id)
    return [_response(row) for row in rows], meta, links


def get_announcement(engine: Engine, user: User, announcement_id: str) -> dict:
    with engine.connect() as conn:
        _assert_permission(conn, user, "read")
        return _response(_find(conn, user.tenant_id, announcement_id))


def _schedule(dto: dict) -> tuple[datetime, datetime]:
    start, end = dto.get("startAt"), dto.get("endAt")
    if not start and not end:
        if dto["status"] == "scheduled":
            raise bad_request("Start and end datetime are required when status is scheduled")
        now = datetime.now().astimezone()
        return to_local(now), to_local(now + timedelta(days=7))
    if not start or not end:
        raise bad_request("Both start and end datetime must be provided together")
    starts, ends = parse(start), parse(end)
    if starts is None or ends is None:
        raise bad_request("Invalid start/end datetime")
    if ends <= starts:
        raise bad_request("End datetime must be after start datetime")
    return to_local(starts), to_local(ends)


def _normalize(conn: Connection, dto: dict, tenant_id) -> dict:
    start, end = _schedule(dto)
    title, message = dto["title"].strip(), dto["message"].strip()
    if not title:
        raise bad_request("Announcement title is required")
    if not message:
        raise bad_request("Announcement message is required")
    roles = None
    if dto["audience"] == "specific_role":
        given = dto.get("targetRoleIds")
        roles = list(dict.fromkeys([] if given is None else given))
        if not roles:
            raise bad_request("targetRoleIds is required for specific_role audience")
        found = repo.count_roles(conn, roles, tenant_id)
        if found != len(roles):
            raise bad_request("One or more target roles are invalid for this tenant")
    return {**{c: dto.get(c) for c in COLUMNS}, "title": title, "message": message,
            "targetRoleIds": roles, "startAt": start, "endAt": end}


def _insert(conn: Connection, values: dict, tenant_id) -> dict:
    return _response(repo.insert(conn, values, tenant_id))


def _notify(conn: Connection, event: str, tenant_id, announcement: dict):
    """Writes the in-app notices and returns what to do once the change is committed."""
    event_id, message, label, url = EVENTS[event]
    users = repo.recipients(conn, tenant_id, announcement["audience"], announcement["targetRoleIds"])
    if not users:
        return lambda engine: None
    title = announcement["title"].strip() or "Announcement"
    kind = {"critical": "error", "warning": "warning"}.get(announcement["type"], "info")
    shown = staff_notice.in_app_enabled(conn, tenant_id, event_id)
    if shown:
        staff_notice.upsert_notifications(conn, [
            {"title": title, "message": message, "type": kind, "entityType": "announcement",
             "entityId": announcement["id"], "actionLabel": label, "actionUrl": url,
             "userId": user, "tenantId": tenant_id} for user in users])

    def after(engine: Engine) -> None:
        if shown:
            staff_notice.publish(str(tenant_id), users, event,
                                 announcementId=announcement["id"])
        for email in staff_notice.user_emails(engine, users):
            staff_notice.send_for_event(engine, tenant_id, event_id, title, message, email)

    return after


def create_announcement(request: Request, user: User, dto: dict) -> dict:
    engine = request.app.state.engine
    with engine.connect() as conn:
        _assert_permission(conn, user, "create", scoped=False)
    with engine.begin() as conn:
        created = _insert(conn, _normalize(conn, dto, user.tenant_id), user.tenant_id)
        after = _notify(conn, "created", user.tenant_id, created)
        log_activity(conn, request, user, "CREATE", "announcement", created["id"], None,
                     _journal(created))
    after(engine)
    return created


def broadcast(request: Request, user: User, dto: dict) -> dict:
    engine = request.app.state.engine
    with engine.connect() as conn:
        _assert_permission(conn, user, "create")
    if user.type != "ADMIN":
        raise forbidden("Only platform admin users can create cross-tenant announcements.")
    if dto["audience"] == "specific_role":
        raise bad_request(
            "specific_role audience is not supported for cross-tenant announcements.")
    selected = dto["deliveryScope"] == "selected_tenants"
    requested = list(dict.fromkeys(dto.get("tenantIds") or [])) if selected else None
    pending = []
    with engine.begin() as conn:
        targets = repo.active_tenant_ids(conn, requested)
        if selected:
            if not requested:
                raise bad_request("tenantIds is required for selected_tenants delivery scope.")
            if len(targets) != len(requested):
                raise bad_request("One or more selected tenants are invalid or inactive.")
        if not targets:
            raise bad_request(
                "No active tenant is available for cross-tenant announcement broadcast.")
        for tenant_id in targets:
            created = _insert(conn, _normalize(conn, dto, tenant_id), tenant_id)
            pending.append(_notify(conn, "created", tenant_id, created))
            write_log(conn, request, user, tenant_id, "CREATE", "announcement", created["id"],
                      None, _journal({**created, "createdAt": {}, "updatedAt": {}}))
    for after in pending:
        after(engine)
    return {"createdCount": len(targets), "tenantIds": targets}


def update_announcement(request: Request, user: User, announcement_id: str, dto: dict) -> dict:
    engine = request.app.state.engine
    with engine.connect() as conn:
        _assert_permission(conn, user, "update")
    with engine.begin() as conn:
        row = _find(conn, user.tenant_id, announcement_id)
        old = _response(row)
        merged = {
            key: dto.get(key) if dto.get(key) is not None else old[key]
            for key in COLUMNS if key != "targetRoleIds"
        }
        # An explicit null clears the roles; an absent field keeps them.
        merged["targetRoleIds"] = (
            dto["targetRoleIds"] if "targetRoleIds" in dto else old["targetRoleIds"])
        values = _normalize(conn, merged, user.tenant_id)
        current = {c: old[c] if c == "targetRoleIds" else row[c] for c in COLUMNS}
        changed = [c for c in COLUMNS if values[c] != current[c]]
        if changed:
            row = repo.update(conn, changed, values, announcement_id)
        saved = _response(row)
        after = _notify(conn, "updated", user.tenant_id, saved)
        log_activity(conn, request, user, "UPDATE", "announcement", saved["id"], _journal(old),
                     _journal(saved))
    after(engine)
    return saved


def delete_announcement(request: Request, user: User, announcement_id: str) -> dict:
    engine = request.app.state.engine
    with engine.connect() as conn:
        _assert_permission(conn, user, "delete")
    with engine.begin() as conn:
        old = _response(_find(conn, user.tenant_id, announcement_id))
        if not repo.soft_delete(conn, user.tenant_id, announcement_id):
            raise not_found("Announcement not found")
        after = _notify(conn, "deleted", user.tenant_id, old)
        log_activity(conn, request, user, "DELETE", "announcement", announcement_id,
                     _journal(old), None)
    after(engine)
    return {"deleted": True}
