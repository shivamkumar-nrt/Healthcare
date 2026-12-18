"""All SQL execution for the blood bank reports. Receives an open connection."""

from app.core.blood_bank import db
from app.common.pipes.pagination import paginate


def paginate_detail(conn, query, config, *, select, source, where, params):
    return paginate(conn, query, config, select=select, source=source, where=where,
                    params=params)


def run_aggregate(conn, select: str, source: str, where: str, group: str, order: str,
                  page_clause: str | None, params: dict) -> list[dict]:
    statement = (
        f'SELECT {select}, COUNT(*) OVER() AS "__total" FROM {source}'
        f" WHERE {where}"
        f" GROUP BY {group}"
        f" ORDER BY {order}")
    if page_clause:
        statement += page_clause
    return [dict(r) for r in db.execute(conn, statement, **params).mappings()]
