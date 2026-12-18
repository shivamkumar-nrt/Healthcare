"""features.service.ts: the platform's feature catalogue."""

from fastapi import Request

from app.core.activity import log_activity
from app.common.filters.errors import forbidden, not_found
from app.core.feature_categories import category_meta
from app.common.interceptors.response import iso_utc
from app.modules.features.repository import features_repository as repo


def to_response(row) -> dict:
    category = category_meta(row["category"])
    return {
        "id": str(row["id"]),
        "featureId": str(row["featureId"]),
        "slug": row["slug"],
        "title": row["title"],
        "description": row["description"],
        "category": row["category"],
        "categoryLabel": category["label"],
        "categoryDescription": category["description"],
        "categoryOrder": category["order"],
        "isActive": row["isActive"],
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def list_features(engine, query: dict):
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_all(conn, query)
    return [to_response(row) for row in rows], meta, links


def list_categories(engine) -> list:
    with engine.connect() as conn:
        found = repo.distinct_categories(conn)
    return sorted(found, key=lambda c: (category_meta(c)["order"], c.casefold()))


def update_feature(request: Request, user, feature_id: str, dto: dict) -> dict:
    if user.type != "ADMIN":
        raise forbidden("Only admin users can modify features.")
    with request.app.state.engine.begin() as conn:
        row = repo.find_by_id(conn, feature_id)
        if not row:
            raise not_found("Feature not found")
        old = to_response(row)
        changes = {}
        for key in ("title", "description"):
            if key in dto:
                # NestJS calls trim() on an explicit null, which fails.
                value = dto[key].strip()
                if value != row[key]:
                    changes[key] = value
        if changes:
            repo.update(conn, row["id"], changes)
        new = to_response(repo.find_by_id_one(conn, feature_id))
        log_activity(conn, request, user, "UPDATE", "feature", new["id"], old, new)
    return new
