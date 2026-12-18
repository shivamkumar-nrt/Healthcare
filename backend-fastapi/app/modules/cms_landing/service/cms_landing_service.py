"""A clinic's landing page sections and menus. Port of CmsLandingService."""

import re

from app.core.activity import log_activity
from app.core.dto import humanize
from app.common.filters.errors import bad_request, not_found
from app.common.interceptors.response import iso_utc
from app.modules.cms_landing.repository import cms_landing_repository as repo
from app.modules.cms_landing.entity.cms_landing_entity import (
    DEFAULTS, ITEM_FIELDS, SECTION_FIELDS, SECTION_KEYS,
)


def _shape(row: dict, fields: tuple) -> dict:
    """A default that was never stored has no id or updatedAt, so neither is sent."""
    shaped = {name: row[name] for name in fields if name in row}
    if "updatedAt" in shaped:
        shaped["updatedAt"] = iso_utc(shaped["updatedAt"])
    return shaped


def _landing(sections: list) -> dict:
    return {"sections": [_shape(s, SECTION_FIELDS)
                         for s in sorted(sections, key=lambda s: s["sortOrder"])]}


def _navigation(items: list) -> dict:
    return {"items": [_shape(i, ITEM_FIELDS)
                      for i in sorted(items, key=lambda i: (i["area"], i["sortOrder"]))]}


def _with_defaults(conn, tenant_id: str) -> list[dict]:
    stored = {}
    for row in repo.stored_sections(conn, tenant_id):
        stored.setdefault(row["sectionKey"], row)
    return [stored.get(d["sectionKey"]) or dict(d) for d in DEFAULTS["sections"]]


def _ensure_sections(engine, tenant_id: str) -> list[dict]:
    with engine.begin() as conn:
        sections = _with_defaults(conn, tenant_id)
        missing = [s for s in sections if "id" not in s]
        if not missing:
            return sections
        for section in missing:
            repo.insert_section(conn, tenant_id, section)
    with engine.connect() as conn:
        return repo.stored_sections(conn, tenant_id)


def _items_with_defaults(conn, tenant_id: str) -> list[dict]:
    return repo.stored_items(conn, tenant_id) or [dict(d) for d in DEFAULTS["navigation"]]


def _ensure_items(engine, tenant_id: str) -> list[dict]:
    with engine.begin() as conn:
        items = _items_with_defaults(conn, tenant_id)
        if "id" in items[0]:
            return items
        for item in items:
            repo.insert_item(conn, tenant_id, item)
    with engine.connect() as conn:
        return repo.stored_items(conn, tenant_id)


def public_landing(engine, slug: str) -> dict | None:
    with engine.connect() as conn:
        tenant = repo.tenant_by_slug(conn, slug)
        if not tenant:
            return None
        return _landing([s for s in _with_defaults(conn, tenant) if s["enabled"]])


def public_navigation(engine, slug: str) -> dict | None:
    with engine.connect() as conn:
        tenant = repo.tenant_by_slug(conn, slug)
        if not tenant:
            return None
        return _navigation([i for i in _items_with_defaults(conn, tenant) if i["enabled"]])


def get_landing(engine, tenant_id: str) -> dict:
    return _landing(_ensure_sections(engine, tenant_id))


def get_navigation(engine, tenant_id: str) -> dict:
    return _navigation(_ensure_items(engine, tenant_id))


# --- sections -----------------------------------------------------------------

def _check_content(key: str, content: dict) -> None:
    strings, lists = {
        "hero": (("badge", "title", "titleHighlight", "subtitle", "ctaPrimary",
                  "ctaSecondary"), "stats"),
        "services": (("badge", "title", "description"), "items"),
        "doctors": (("badge", "title"), None),
        "about": (("sectionBadge", "title", "description"), "features"),
        "testimonials": (("badge", "title"), "items"),
        "cta": (("title", "subtitle", "ctaPrimary", "ctaSecondary", "phone"), None),
    }[key]
    for name in strings:
        value = content.get(name)
        if not isinstance(value, str) or not value.strip():
            raise bad_request(humanize(f"{name} is required"))
    if lists:
        value = content.get(lists)
        if not isinstance(value, list):
            raise bad_request(humanize(f"{lists} must be an array"))
        if any(not isinstance(item, (dict, list)) for item in value):
            raise bad_request(humanize(f"{lists} must contain objects only"))
    if key == "doctors" and "featuredDoctorIds" in content \
            and not isinstance(content["featuredDoctorIds"], list):
        raise bad_request(humanize("featuredDoctorIds must be an array"))


def _section(engine, tenant_id: str, key: str) -> dict:
    if key not in SECTION_KEYS:
        raise bad_request("Unsupported CMS landing section")
    for section in _ensure_sections(engine, tenant_id):
        if section["sectionKey"] == key:
            return section
    raise not_found("CMS landing section not found")


def _save_section(conn, section: dict) -> dict:
    """updatedAt stays: NestJS's save() writes the loaded value back on a non-UTC server."""
    repo.save_section(conn, section)
    return section


def _change_section(request, user, key: str, change: dict, action: str) -> dict:
    section = _section(request.app.state.engine, user.tenant_id, key)
    old = _shape(section, SECTION_FIELDS)
    if "content" in change:
        _check_content(key, change["content"])
    with request.app.state.engine.begin() as conn:
        saved = _save_section(conn, {**section, **change})
        result = _shape(saved, SECTION_FIELDS)
        log_activity(conn, request, user, action, "cms_landing_section", saved["id"], old, result)
    return result


def update_section(request, user, key: str, content: dict) -> dict:
    return _change_section(request, user, key, {"content": content}, "UPDATE")


def update_visibility(request, user, key: str, enabled: bool) -> dict:
    return _change_section(request, user, key, {"enabled": enabled}, "STATUS_CHANGE")


def update_section_order(request, user, items: list) -> dict:
    sections = _ensure_sections(request.app.state.engine, user.tenant_id)
    old = _landing(sections)
    order = {item["sectionKey"]: int(item["sortOrder"]) for item in items}
    with request.app.state.engine.begin() as conn:
        saved = [_save_section(conn, {**s, "sortOrder": order.get(s["sectionKey"], s["sortOrder"])})
                 for s in sections]
        result = _landing(saved)
        log_activity(conn, request, user, "UPDATE", "cms_landing_sections", user.tenant_id,
                     old, result)
    return result


# --- navigation ---------------------------------------------------------------

def _normalise(dto: dict) -> dict:
    label, url, kind = dto["label"].strip(), dto["url"].strip(), dto["linkType"]
    if not label:
        raise bad_request("Navigation label is required")
    if not url:
        raise bad_request("Navigation URL is required")
    if kind == "internal" and not url.startswith("/"):
        raise bad_request("Internal navigation URLs must start with /")
    if kind == "external" and not re.fullmatch(r"https?://\S+", url, re.IGNORECASE):
        raise bad_request("External navigation URLs must start with http:// or https://")
    order, enabled, new_tab = (dto.get(k) for k in ("sortOrder", "enabled", "openInNewTab"))
    return {"area": dto["area"], "label": label, "url": url, "linkType": kind,
            "sortOrder": 100 if order is None else int(order),
            "enabled": True if enabled is None else enabled,
            "openInNewTab": kind == "external" if new_tab is None else new_tab}


def _item(conn, tenant_id: str, item_id: str) -> dict:
    row = repo.find_item(conn, tenant_id, item_id)
    if not row:
        raise not_found("CMS navigation item not found")
    return row


def create_item(request, user, dto: dict) -> dict:
    values = _normalise(dto)
    with request.app.state.engine.begin() as conn:
        saved = repo.insert_item(conn, user.tenant_id, values)
        result = _shape(saved, ITEM_FIELDS)
        log_activity(conn, request, user, "CREATE", "cms_navigation_item", saved["id"],
                     None, result)
    return result


def _save_item(conn, item: dict) -> dict:
    """updatedAt stays, as in _save_section."""
    repo.save_item(conn, item)
    return item


def update_item(request, user, item_id: str, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        item = _item(conn, user.tenant_id, item_id)
        old = _shape(item, ITEM_FIELDS)
        saved = _save_item(conn, {**item, **_normalise(dto)})
        result = _shape(saved, ITEM_FIELDS)
        log_activity(conn, request, user, "UPDATE", "cms_navigation_item", saved["id"],
                     old, result)
    return result


def delete_item(request, user, item_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        old = _shape(_item(conn, user.tenant_id, item_id), ITEM_FIELDS)
        if not repo.delete_item(conn, user.tenant_id, item_id):
            raise not_found("CMS navigation item not found")
        log_activity(conn, request, user, "DELETE", "cms_navigation_item", item_id, old, None)
    return {"deleted": True}


def update_item_order(request, user, entries: list) -> dict:
    items = _ensure_items(request.app.state.engine, user.tenant_id)
    old = _navigation(items)
    order = {entry["id"]: int(entry["sortOrder"]) for entry in entries}
    with request.app.state.engine.begin() as conn:
        saved = [_save_item(conn, {**i, "sortOrder": order.get(i["id"], i["sortOrder"])})
                 for i in items]
        result = _navigation(saved)
        log_activity(conn, request, user, "UPDATE", "cms_navigation_items", user.tenant_id,
                     old, result)
    return result
