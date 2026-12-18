"""All SQL for pharmacy communications. Receives an open connection; owns no transactions."""

from app.core.pharmacy_common import fetch_all
from app.common.pipes.pagination import paginate
from app.modules.pharmacy_communications.entity.pharmacy_communications_entity import LOG_TABLE, PAGE


def paginate_log(conn, query: dict, where: list, params: dict):
    return paginate(conn, query, PAGE, select="l.*",
                    source=f"{LOG_TABLE} l", where=where, params=params)


def count_by_channel_status(conn, where: list, params: dict) -> list:
    return fetch_all(conn, 'SELECT l.channel, l.status, COUNT(*) AS count FROM'
                           f' {LOG_TABLE} l WHERE {" AND ".join(where)}'
                           ' GROUP BY l.channel, l.status', **params)
