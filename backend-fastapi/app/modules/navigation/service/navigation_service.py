"""navigation.service.ts: each user's bookmarks and recent searches."""

import json
import re
from datetime import UTC, datetime

from app.common.interceptors.response import iso_utc
from app.modules.navigation.repository import navigation_repository as repo
from app.modules.navigation.entity.navigation_entity import EPOCH, MAX_BOOKMARKS, MAX_RECENT_SEARCHES


def _bookmarks(values) -> list:
    deduped = {}
    for raw in values or []:
        value = "" if raw is None else str(raw).strip()
        if not value:
            continue
        if len(deduped) >= MAX_BOOKMARKS:
            break
        deduped[value] = True
    return list(deduped)


def _squash(term: str) -> str:
    return re.sub(r"\s+", " ", term.strip())


def _time(value) -> float | None:
    try:
        return datetime.fromisoformat(value).timestamp()
    except (TypeError, ValueError):
        return None


def _recent(entries) -> list:
    seen, normalized = set(), []
    for raw in entries or []:
        raw = raw if isinstance(raw, dict) else {}
        term = _squash(str(raw.get("term") or ""))
        if not term or term.lower() in seen:
            continue
        seen.add(term.lower())
        searched = raw.get("lastSearchedAt")
        normalized.append({"term": term,
                           "lastSearchedAt": searched if _time(searched) is not None else EPOCH})
        if len(normalized) >= MAX_RECENT_SEARCHES:
            break
    return sorted(normalized, key=lambda e: _time(e["lastSearchedAt"]), reverse=True)


def _preference(conn, user_id: str) -> dict:
    """The user's row, or an unsaved empty one."""
    row = repo.find_by_user(conn, user_id)
    if not row:
        return {"id": None, "stored": None, "bookmarks": [], "recentSearches": []}
    return {"id": row["id"], "stored": (row["bookmarks"], row["recentSearches"]),
            "bookmarks": _bookmarks(row["bookmarks"]),
            "recentSearches": _recent(row["recentSearches"])}


def _save(conn, user_id: str, pref: dict) -> None:
    values = {"bookmarks": json.dumps(pref["bookmarks"]),
              "recent": json.dumps(pref["recentSearches"])}
    if pref["id"] is None:
        repo.insert(conn, user_id, values)
    elif pref["stored"] != (pref["bookmarks"], pref["recentSearches"]):
        repo.update(conn, pref["id"], values)


def get_bookmarks(engine, user_id: str) -> list:
    with engine.connect() as conn:
        return _preference(conn, user_id)["bookmarks"]


def replace_bookmarks(engine, user_id: str, bookmarks: list) -> list:
    with engine.begin() as conn:
        pref = _preference(conn, user_id)
        pref["bookmarks"] = _bookmarks(bookmarks)
        _save(conn, user_id, pref)
    return pref["bookmarks"]


def toggle_bookmark(engine, user_id: str, route_id: str) -> dict:
    route_id = route_id.strip()
    with engine.begin() as conn:
        pref = _preference(conn, user_id)
        exists = route_id in pref["bookmarks"]
        if exists:
            pref["bookmarks"] = [b for b in pref["bookmarks"] if b != route_id]
        elif len(pref["bookmarks"]) < MAX_BOOKMARKS:
            pref["bookmarks"] = [*pref["bookmarks"], route_id]
        _save(conn, user_id, pref)
    return {"routeId": route_id, "bookmarked": not exists and route_id in pref["bookmarks"],
            "bookmarks": pref["bookmarks"]}


def get_recent_searches(engine, user_id: str) -> list:
    with engine.connect() as conn:
        return _preference(conn, user_id)["recentSearches"]


def add_recent_search(engine, user_id: str, term: str) -> list:
    term = _squash(term)
    with engine.begin() as conn:
        pref = _preference(conn, user_id)
        if not term:
            return pref["recentSearches"]
        others = [e for e in pref["recentSearches"] if e["term"].lower() != term.lower()]
        entry = {"term": term, "lastSearchedAt": iso_utc(datetime.now(UTC))}
        pref["recentSearches"] = [entry, *others][:MAX_RECENT_SEARCHES]
        _save(conn, user_id, pref)
    return pref["recentSearches"]


def delete_recent_search(engine, user_id: str, term: str | None) -> dict:
    with engine.begin() as conn:
        pref = _preference(conn, user_id)
        clear = not (term or "").strip()
        existing = pref["recentSearches"]
        pref["recentSearches"] = [] if clear else [
            e for e in existing if e["term"].lower() != term.strip().lower()]
        _save(conn, user_id, pref)
    removed = clear or len(pref["recentSearches"]) != len(existing)
    return {"removed": removed, "clearedAll": clear, "recentSearches": pref["recentSearches"]}
