"""The clinic's audit trail: its last 200 activity entries. Port of
audit-log.service.ts."""

import datetime as dt
import re

from sqlalchemy.engine import Engine

from app.common.guards.auth import User
from app.common.filters.errors import ApiError, forbidden
from app.common.guards.permissions import assert_permission
from app.common.interceptors.response import iso_utc
from app.modules.audit.repository import audit_repository as repo
from app.modules.audit.entity.audit_entity import DEVICES, LOGIN_HISTORY_PERMISSIONS, VIEWS  # noqa: F401


def _title(value: str) -> str:
    value = re.sub(r"\s+", " ", re.sub(r"[_:.-]+", " ", value)).strip()
    return re.sub(r"\b\w", lambda m: m[0].upper(), value, flags=re.ASCII)


def _action_type(action: str) -> str:
    value = action.lower()
    for kind, words in (("login", ("login",)), ("logout", ("logout",)), ("delete", ("delete",)),
                        ("create", ("create", "upload")), ("update", ("update", "change")),
                        ("export", ("export", "download")), ("read", ("view",)),
                        ("settings", ("setting",)), ("auth", ("password", "otp", "auth"))):
        if any(word in value for word in words):
            return kind
    return "read"


def _severity(log) -> str:
    action = log["action"].lower()
    if "delete" in action:
        return "Critical"
    if any(word in action for word in ("password", "permission", "role")):
        return "High"
    return "Medium" if log["oldData"] is not None or log["newData"] is not None else "Low"


def _status(action: str) -> str:
    value = action.lower()
    return "Failed" if "failed" in value else "Warning" if "warning" in value else "Success"


def _device(agent: str | None) -> str:
    value = (agent or "").lower()
    return next((name for name, words in DEVICES if any(w in value for w in words)), "Desktop")


def _browser(agent: str | None) -> str:
    value = (agent or "").lower()
    if "edg" in value:
        return "Edge"
    if "firefox" in value:
        return "Firefox"
    if "safari" in value and "chrome" not in value:
        return "Safari"
    if "chrome" in value:
        return "Chrome"
    return "Browser" if value else "Unknown"


def _row(log, actor) -> dict:
    name, role = "System User", None
    if actor:
        full = " ".join(x for x in (actor["firstName"], actor["lastName"]) if x)
        name, role = full or actor["email"] or name, actor["role"]
    action = _title(log["action"])
    resource = _title(log["entityType"] or "Record")
    row = {
        "id": str(log["id"]),
        "timestamp": iso_utc(log["createdAt"]),
        "userId": str(log["actorUserId"]),
        "userName": name,
        "userRole": role if role is not None else _title(log["actorNamespace"]),
        "action": action,
        "actionType": _action_type(log["action"]),
        "module": resource.split(" ")[0] or "System",
        "resource": resource,
        "resourceId": log["entityId"] if log["entityId"] is not None else "-",
        "ipAddress": log["ip"] if log["ip"] is not None else "-",
        "userAgent": log["userAgent"] if log["userAgent"] is not None else "-",
        "device": _device(log["userAgent"]),
        "browser": _browser(log["userAgent"]),
        "location": "-",
        "status": _status(log["action"]),
        "severity": _severity(log),
        "details": f"{action} {resource}".strip(),
    }
    for key, column in (("oldValue", "oldData"), ("newValue", "newData")):
        if log[column] is not None:
            row[key] = log[column]
    row["sessionId"] = log["requestId"] if log["requestId"] is not None else str(log["id"])
    return row


def _may_view_logins(conn, user: User) -> None:
    for permission in LOGIN_HISTORY_PERMISSIONS:
        try:
            assert_permission(conn, user.id, user.type, permission, user.tenant_id)
            return
        except ApiError:
            continue
    raise forbidden("Permission denied")


def list_logs(engine: Engine, user: User, query: dict) -> dict:
    view = query.get("view")
    with engine.connect() as conn:
        if view == "login-history":
            _may_view_logins(conn, user)
        logs = repo.recent_logs(conn, user.tenant_id)
        ids = list({str(log["actorUserId"]) for log in logs})
        actors = repo.actors_by_id(conn, user.tenant_id, ids)
    by_id = {str(actor["id"]): actor for actor in actors}
    rows = [_row(log, by_id.get(str(log["actorUserId"]))) for log in logs]

    if view == "login-history":
        rows = [r for r in rows if r["actionType"] in ("login", "logout", "auth")]
    elif view == "data-changes":
        # An empty object counts, as it is truthy to JavaScript.
        rows = [r for r in rows if "oldValue" in r or "newValue" in r]
    search = (query.get("search") or "").strip().lower()
    if search:
        rows = [r for r in rows if any(search in r[key].lower() for key in (
            "id", "userName", "action", "details", "resource", "ipAddress"))]

    today = dt.datetime.now(dt.UTC).date().isoformat()
    users = {r["userId"]: {"id": r["userId"], "name": r["userName"]} for r in rows}
    return {
        "rows": rows,
        "stats": {
            "total": len(rows),
            "today": sum(r["timestamp"].startswith(today) for r in rows),
            "critical": sum(r["severity"] in ("Critical", "High") for r in rows),
            "failed": sum(r["status"] == "Failed" for r in rows),
            "uniqueUsers": len({r["userId"] for r in rows}),
        },
        "filterOptions": {
            "modules": sorted({r["module"] for r in rows}),
            # Near enough to localeCompare: case-blind, lower case first on a tie.
            "users": sorted(users.values(),
                            key=lambda u: (u["name"].casefold(), u["name"].swapcase())),
        },
    }


def export_logs(engine: Engine, user: User, query: dict) -> tuple[str, str]:
    """(file name, CSV text)."""
    lines = [("Event ID", "Timestamp", "User", "Action", "Module", "Resource", "Status",
              "Severity")]
    lines += [
        tuple(r[key] for key in ("id", "timestamp", "userName", "action", "module", "resource",
                                 "status", "severity"))
        for r in list_logs(engine, user, query)["rows"]
    ]
    content = "\n".join(
        ",".join('"' + cell.replace('"', '""') + '"' for cell in line) for line in lines)
    return f"audit-{query.get('view') or 'activity'}.csv", content
