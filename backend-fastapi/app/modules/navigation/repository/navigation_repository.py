"""All SQL for navigation preferences. Receives an open connection; owns no transactions."""

from sqlalchemy import text


def find_by_user(conn, user_id: str):
    return conn.execute(
        text('SELECT id, bookmarks, "recentSearches" FROM navigation_preferences'
             ' WHERE "userId" = :user AND "deletedAt" IS NULL'), {"user": user_id}).mappings().first()


def insert(conn, user_id: str, values: dict) -> None:
    conn.execute(
        text('INSERT INTO navigation_preferences ("userId", bookmarks, "recentSearches")'
             " VALUES (:user, CAST(:bookmarks AS jsonb), CAST(:recent AS jsonb))"),
        {**values, "user": user_id})


def update(conn, pref_id, values: dict) -> None:
    conn.execute(
        text("UPDATE navigation_preferences SET bookmarks = CAST(:bookmarks AS jsonb),"
             ' "recentSearches" = CAST(:recent AS jsonb) WHERE id = :id'),
        {**values, "id": pref_id})
