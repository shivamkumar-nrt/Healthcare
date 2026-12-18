from sqlalchemy import create_engine
from sqlalchemy.engine import Engine


def make_engine(database_url: str) -> Engine:
    # UTC session, matching the NestJS DataSource: now() must write UTC wall-clock.
    return create_engine(
        database_url, pool_pre_ping=True, hide_parameters=True,  # no PHI in logged errors
        connect_args={"options": "-c timezone=UTC"}
    )
