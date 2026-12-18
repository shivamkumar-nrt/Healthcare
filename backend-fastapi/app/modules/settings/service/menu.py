"""settings/menu-visibility: which menus each role does not see."""

from fastapi import Request

from app.common.guards.auth import User
from app.core.cross_tenant_audit import write_log
from app.common.filters.errors import bad_request, not_found
from app.modules.navigation.entity.navigation_entity import MANIFEST
from app.modules.settings.entity.menu import LOCKED, TABLE
from app.modules.settings.repository import base as store
from app.modules.settings.repository import menu as repo


def hideable_items() -> list:
    items = []
    for module in MANIFEST["modules"]:
        items.append(module["id"])
        items += [f"{module['id']}/{tab['id']}" for tab in module["tabs"]
                  if not tab.get("shownUnder")]
    return items


def list_roles(engine, tenant_id: str) -> list:
    with engine.connect() as conn:
        found = repo.list_roles(conn, tenant_id)
    return [{"id": str(row.id), "name": row.name} for row in found if row.scope != "pharmacy"]


def get_settings(conn, tenant_id: str) -> dict:
    row = store.find_row(conn, TABLE, tenant_id)
    hidden = (row and row["hiddenByRole"]) or {}
    if not hidden:
        return {"hiddenByRole": {}}
    live = repo.live_role_ids(conn, list(hidden), tenant_id)
    known = set(hideable_items())
    result = {}
    for role_id in live:
        items = [item for item in hidden.get(role_id) or [] if item in known]
        if items:
            result[role_id] = items
    return {"hiddenByRole": result}


def current_settings(engine, tenant_id: str) -> dict:
    with engine.connect() as conn:
        return get_settings(conn, tenant_id)


def update_role(request: Request, user: User, role_id: str, hidden: list) -> dict:
    with request.app.state.engine.begin() as conn:
        name = repo.role_name(conn, role_id, user.tenant_id)
        if name is None:
            raise not_found("Role not found.")
        requested = list(dict.fromkeys(item.strip() for item in hidden))
        ordered = hideable_items()
        for item in requested:
            if item not in ordered:
                raise bad_request(f"Unknown menu entry: {item}")
            if item in LOCKED:
                raise bad_request(f"This menu cannot be hidden: {item}")
        normalized = [item for item in ordered if item in requested]
        row = store.find_row(conn, TABLE, user.tenant_id)
        stored = dict(row["hiddenByRole"]) if row else {}
        previous = stored.get(role_id) or []
        if normalized:
            stored[role_id] = normalized
        else:
            stored.pop(role_id, None)
        if row:
            row = store.save_row(conn, TABLE, row, {"hiddenByRole": stored})
        else:
            row = store.insert_row(conn, TABLE,
                                   {"tenantId": user.tenant_id, "hiddenByRole": stored})
        entry = {"roleId": role_id, "roleName": name}
        write_log(conn, request, user, user.tenant_id, "UPDATE", "menu_visibility_setting",
                  str(row["id"]), {**entry, "hiddenItems": previous},
                  {**entry, "hiddenItems": normalized})
        return get_settings(conn, user.tenant_id)


def my_hidden_items(engine, user: User) -> dict:
    with engine.connect() as conn:
        role_id = repo.user_role_id(conn, user.id, user.tenant_id)
        if not role_id:
            return {"hiddenItems": []}
        row = store.find_row(conn, TABLE, user.tenant_id)
    stored = (row and row["hiddenByRole"]) or {}
    known = set(hideable_items())
    return {"hiddenItems": [item for item in stored.get(str(role_id)) or []
                            if item in known and item not in LOCKED]}
