"""CMS pages. Port of cms-pages.service.ts."""

import re

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.core.activity import log_activity
from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request, not_found
from app.common.interceptors.response import iso_utc
from app.modules.cms_pages.repository import cms_pages_repository as repo
from app.modules.cms_pages.entity.cms_pages_entity import (  # noqa: F401  (constants re-exported)
    INPUT, NULLABLE, OG_TYPES, SLUG, STATUSES, STORED, TWITTER_CARDS)

def _response(row) -> dict:
    return {
        "id": str(row["id"]),
        **{key: row[key] for key in INPUT},
        "updatedByUserId": str(row["updatedByUserId"]) if row["updatedByUserId"] else None,
        "updatedByName": row["updatedByNameSnapshot"],
        "viewsCount": row["viewsCount"],
        "wordCount": row["wordCount"],
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def _find(conn: Connection, tenant_id: str, page_id: str):
    row = repo.find(conn, tenant_id, page_id)
    if not row:
        raise not_found("CMS page not found")
    return row


def _normalize(payload: dict) -> dict:
    title, content = payload["title"].strip(), payload["content"].strip()
    slug = payload["slug"].strip().lower()
    if not title:
        raise bad_request("Page title is required")
    if not slug:
        raise bad_request("Page slug is required")
    if not SLUG.fullmatch(slug):
        raise bad_request("Page slug must contain lowercase letters, numbers, and hyphens only")
    if not content:
        raise bad_request("Page content is required")

    def chosen(key, default):
        value = payload.get(key)
        return (default if value is None else value).strip().lower()

    plain = re.sub(r"&nbsp;", " ", re.sub(r"<[^>]*>", " ", content), flags=re.IGNORECASE)
    return {
        "title": title, "slug": slug, "content": content,
        "status": chosen("status", "draft"),
        "ogType": chosen("ogType", "website"),
        "twitterCard": chosen("twitterCard", "summary_large_image"),
        **{key: (payload.get(key) or "").strip() or None for key in NULLABLE},
        "wordCount": len(plain.split()),
    }


def _assert_unique_slug(conn: Connection, tenant_id: str, slug: str, exclude=None) -> None:
    if repo.slug_exists(conn, tenant_id, slug, exclude):
        raise ApiError(409, "A page with this slug already exists")


def _updater(conn: Connection, user: User) -> dict:
    row = repo.find_updater(conn, user.id, user.tenant_id)
    if not row:
        return {"updatedByUserId": user.id, "updatedByNameSnapshot": "Unknown User"}
    name = f"{row['firstName'] or ''} {row['lastName'] or ''}".strip() or row["email"]
    return {"updatedByUserId": user.id, "updatedByNameSnapshot": name}


def list_pages(engine: Engine, tenant_id: str, query: dict):
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_pages(conn, query, tenant_id)
    return [_response(row) for row in rows], meta, links


def get_page(engine: Engine, tenant_id: str, page_id: str) -> dict:
    with engine.connect() as conn:
        return _response(_find(conn, tenant_id, page_id))


def create_page(request: Request, user: User, dto: dict) -> dict:
    values = _normalize(dto)
    with request.app.state.engine.begin() as conn:
        _assert_unique_slug(conn, user.tenant_id, values["slug"])
        values |= _updater(conn, user) | {"tenantId": user.tenant_id, "viewsCount": 0}
        page_id = repo.insert(conn, values)
        result = _response(_find(conn, user.tenant_id, page_id))
        log_activity(conn, request, user, "CREATE", "cms_page", page_id, None, result)
    return result


def update_page(request: Request, user: User, page_id: str, dto: dict) -> dict:
    """A null or absent field keeps what is stored; "" clears an optional one."""
    with request.app.state.engine.begin() as conn:
        row = _find(conn, user.tenant_id, page_id)
        old = _response(row)
        values = _normalize(
            {key: row[key] if dto.get(key) is None else dto[key] for key in INPUT}
        )
        _assert_unique_slug(conn, user.tenant_id, values["slug"], str(row["id"]))
        values |= _updater(conn, user)
        before = {key: row[key] for key in STORED} | {"updatedByUserId": old["updatedByUserId"]}
        if values != before:
            repo.update(conn, user.tenant_id, page_id, values)
        result = _response(_find(conn, user.tenant_id, page_id))
        log_activity(conn, request, user, "UPDATE", "cms_page", page_id, old, result)
    return result


def delete_page(request: Request, user: User, page_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        old = _response(_find(conn, user.tenant_id, page_id))
        repo.soft_delete(conn, user.tenant_id, page_id)
        log_activity(conn, request, user, "DELETE", "cms_page", page_id, old, None)
    return {"deleted": True}
