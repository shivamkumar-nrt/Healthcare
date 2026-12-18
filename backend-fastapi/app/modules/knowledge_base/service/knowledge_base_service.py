"""Knowledge base articles. Tenants read published ones: their own and the platform's."""

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.core.activity import log_activity
from app.common.guards.auth import User
from app.common.filters.errors import bad_request, forbidden, not_found
from app.common.guards.permissions import assert_permission
from app.common.interceptors.response import iso_utc
from app.modules.knowledge_base.repository import knowledge_base_repository as repo
from app.modules.knowledge_base.entity.knowledge_base_entity import EDITABLE, PUBLISHED


def _response(row) -> dict:
    author = row["authorUserId"]
    return {
        "id": str(row["id"]), "articleNumber": row["articleNumber"], "title": row["title"],
        "excerpt": row["excerpt"], "content": row["content"], "category": row["category"],
        "status": row["status"], "tags": row["tags"] or [],
        "authorUserId": None if author is None else str(author),
        "authorName": row["authorNameSnapshot"], "viewsCount": row["viewsCount"],
        "helpfulCount": row["helpfulCount"], "notHelpfulCount": row["notHelpfulCount"],
        "createdAt": iso_utc(row["createdAt"]), "updatedAt": iso_utc(row["updatedAt"]),
    }


def _assert_permission(conn: Connection, user: User, action: str) -> None:
    key = action
    if action == "read":
        key = f"{'admin' if user.type == 'ADMIN' else 'tenant'}:knowledge_base:read"
    assert_permission(conn, user.id, user.type, key, user.tenant_id)
    if not user.tenant_id:
        raise forbidden("Authenticated user does not have tenant scope.")


def _scope(user: User) -> list[str]:
    """Platform admins see every article of their own tenant."""
    own = ['a."tenantId" = :tenant'] if user.type == "ADMIN" else list(PUBLISHED)
    return [*own, 'a."deletedAt" IS NULL']


def _find(conn: Connection, user: User, article_id: str, *, own: bool = False):
    scope = ['a."tenantId" = :tenant', 'a."deletedAt" IS NULL'] if own else _scope(user)
    row = repo.find_one(conn, scope, article_id, user.tenant_id)
    if not row:
        raise not_found("Knowledge base article not found")
    return row


def list_articles(engine: Engine, user: User, query: dict):
    with engine.connect() as conn:
        _assert_permission(conn, user, "read")
        rows, meta, links = repo.paginate_all(conn, query, _scope(user), user.tenant_id)
    return [_response(row) for row in rows], meta, links


def get_article(engine: Engine, user: User, article_id: str) -> dict:
    with engine.connect() as conn:
        _assert_permission(conn, user, "read")
        return _response(_find(conn, user, article_id))


def submit_feedback(engine: Engine, user: User, article_id: str, helpful: bool) -> dict:
    with engine.begin() as conn:
        _assert_permission(conn, user, "read")
        _find(conn, user, article_id)
        row = repo.add_feedback(conn, article_id, helpful)
    return dict(row)


def _normalize(dto: dict) -> dict:
    title, excerpt, content = (dto[k].strip() for k in ("title", "excerpt", "content"))
    tags = dict.fromkeys(tag.strip() for tag in dto.get("tags") or [])
    for value, label in ((title, "title"), (excerpt, "excerpt"), (content, "content")):
        if not value:
            raise bad_request(f"Article {label} is required")
    status = dto.get("status")
    return {"title": title, "excerpt": excerpt, "content": content, "category": dto["category"],
            "status": "draft" if status is None else status,
            "tags": [tag for tag in tags if tag][:20]}


def _author(conn: Connection, user: User) -> dict:
    row = repo.find_author(conn, user.id, user.tenant_id)
    if not row:
        return {"authorUserId": user.id, "authorNameSnapshot": "Unknown User"}
    name = f"{row['firstName'] or ''} {row['lastName'] or ''}".strip() or row["email"]
    return {"authorUserId": str(row["id"]), "authorNameSnapshot": name}


def create_article(request: Request, user: User, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        _assert_permission(conn, user, "admin:knowledge_base:create")
        values = {**_normalize(dto), **_author(conn, user), "tenantId": user.tenant_id}
        article_id = repo.insert(conn, values)
        created = _response(_find(conn, user, str(article_id), own=True))
        # TypeORM does not read back the number the database assigned.
        del created["articleNumber"]
        log_activity(conn, request, user, "CREATE", "knowledge_base_article", created["id"],
                     None, created)
    return created


def update_article(request: Request, user: User, article_id: str, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        _assert_permission(conn, user, "admin:knowledge_base:update")
        old = _response(_find(conn, user, article_id, own=True))
        merged = {k: old[k] if dto.get(k) is None else dto[k] for k in EDITABLE}
        values = {**_normalize(merged), **_author(conn, user)}
        changed = [k for k, v in values.items() if v != old.get(
            "authorName" if k == "authorNameSnapshot" else k)]
        if changed:
            repo.update(conn, article_id, values, changed)
        saved = _response(_find(conn, user, article_id, own=True))
        log_activity(conn, request, user, "UPDATE", "knowledge_base_article", saved["id"], old,
                     saved)
    return saved


def delete_article(request: Request, user: User, article_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        _assert_permission(conn, user, "admin:knowledge_base:delete")
        old = _response(_find(conn, user, article_id, own=True))
        repo.soft_delete(conn, article_id)
        log_activity(conn, request, user, "DELETE", "knowledge_base_article", article_id, old,
                     None)
    return {"deleted": True}
