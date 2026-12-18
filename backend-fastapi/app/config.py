import os
from dataclasses import dataclass

from sqlalchemy.engine import URL


@dataclass(frozen=True)
class Settings:
    database_url: str
    jwt_secret: str
    session_enforcement: str
    root_domains: frozenset[str]


def load_settings() -> Settings:
    """Fails fast on a missing secret, as the NestJS app does."""
    jwt_secret = os.environ.get("JWT_SECRET")
    if not jwt_secret:
        raise RuntimeError("JWT_SECRET is not configured")

    database_url = os.environ.get("DATABASE_URL") or URL.create(
        "postgresql+psycopg2",
        username=os.environ.get("DB_USER", "postgres"),
        password=os.environ.get("DB_PASS", "postgres"),
        host=os.environ.get("DB_HOST", "localhost"),
        port=int(os.environ.get("DB_PORT", "5432")),
        database=os.environ.get("DB_NAME", "klinivate_emr"),
    ).render_as_string(hide_password=False)

    domains = (
        os.environ.get("ROOT_DOMAIN"),
        os.environ.get("NEXT_PUBLIC_ROOT_DOMAIN"),
        "klinivate.com",
    )
    return Settings(
        database_url=database_url,
        jwt_secret=jwt_secret,
        session_enforcement=os.environ.get("AUTH_SESSION_ENFORCEMENT", ""),
        root_domains=frozenset(d.strip().lower() for d in domains if d and d.strip()),
    )
