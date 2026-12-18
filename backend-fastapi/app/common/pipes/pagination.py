"""Port of nestjs-paginate 12.8.3, as far as the ported modules use it.

Column names reach SQL only through a module's own `columns` map and every
value is bound, so query parameters cannot inject SQL.
"""

import math
import re
from dataclasses import dataclass, field
from urllib.parse import quote

from fastapi import Request
from sqlalchemy import text
from sqlalchemy.engine import Connection

# What `new URL()` leaves unencoded in a query string.
_URL_SAFE = "!#$%&()*+,-./:;=?@[\\]^_`{|}~"
_COMPARATORS = {"$and", "$or"}
_SUFFIXES = {"$not"}
_OPERATORS = {
    "$eq": "=", "$gt": ">", "$gte": ">=", "$lt": "<", "$lte": "<=",
    "$in": None, "$null": None, "$btw": None, "$ilike": None, "$sw": None, "$contains": None,
}


@dataclass(frozen=True)
class Config:
    columns: dict[str, str]  # public name -> SQL expression
    sortable: tuple[str, ...]
    searchable: tuple[str, ...]
    default_sort: tuple[tuple[str, str], ...]
    filterable: dict[str, tuple[str, ...]] = field(default_factory=dict)
    default_limit: int = 10
    max_limit: int = 100


def _int(value) -> int | None:
    """JavaScript's parseInt: leading digits count, the rest is ignored."""
    match = re.match(r"\s*([+-]?\d+)", value or "")
    return int(match[1]) if match else None


def parse_query(request: Request) -> dict:
    params: dict[str, list[str]] = {}
    for key, value in request.query_params.multi_items():
        params.setdefault(key, []).append(value)
    collapse = lambda values: values[0] if len(values) == 1 else values
    filters = {
        key.replace("filter.", "", 1): collapse(values)
        for key, values in params.items()
        if "filter." in key
    }
    sort_by = [s.split(":") for s in params.get("sortBy", []) if s.count(":") == 1]
    return {
        "page": _int(params.get("page", [None])[-1]),
        "limit": _int(params.get("limit", [None])[-1]),
        "sortBy": sort_by or None,
        "searchBy": [s for s in params.get("searchBy", []) if s] or None,
        "search": ",".join(params.get("search", [])) or None,
        "filter": filters or None,
        "path": request.url.path,
    }


def _token(raw: str):
    comparator, suffix, operator, used = "$and", None, "$eq", []
    for part in raw.split(":")[:4]:
        if part in _COMPARATORS:
            comparator = part
        elif part in _SUFFIXES:
            suffix = part
        elif part in _OPERATORS:
            operator = part
        else:
            break
        used.append(part)
    value = raw.replace(":".join(used) + ":", "", 1) if used else raw
    return comparator, suffix, operator, value


def _condition(column: str, operator: str, value: str, name: str, params: dict) -> str:
    if operator == "$null":
        return f"{column} IS NULL"
    if operator in ("$in", "$contains"):
        keys = []
        for index, item in enumerate(value.split(",")):
            params[f"{name}_{index}"] = item
            keys.append(f":{name}_{index}")
        return f"{column} IN ({', '.join(keys)})"
    if operator == "$btw":
        low, high = (value.split(",") + [None])[:2]
        params[f"{name}_low"], params[f"{name}_high"] = low, high
        return f"{column} BETWEEN :{name}_low AND :{name}_high"
    if operator in ("$ilike", "$sw"):
        params[name] = f"%{value}%" if operator == "$ilike" else f"{value}%"
        return f"CAST({column} AS text) ILIKE :{name}"
    params[name] = value
    return f"{column} {_OPERATORS[operator]} :{name}"


def _filters(query: dict, config: Config, params: dict) -> list[str]:
    any_of, all_of = [], []
    for position, (column, raw_values) in enumerate((query["filter"] or {}).items()):
        allowed = config.filterable.get(column)
        if allowed is None:
            continue
        parts, group = [], None
        for index, raw in enumerate(raw_values if isinstance(raw_values, list) else [raw_values]):
            comparator, suffix, operator, value = _token(raw)
            if (operator != "$eq" and operator not in allowed) or (suffix and suffix not in allowed):
                continue
            sql = _condition(config.columns[column], operator, value, f"f{position}_{index}", params)
            sql = f"NOT ({sql})" if suffix else sql
            parts.append((comparator, sql))
            group = group or comparator
        if not parts:
            continue
        joined = parts[0][1]
        for comparator, sql in parts[1:]:
            joined += f" {'OR' if comparator == '$or' else 'AND'} {sql}"
        (any_of if group == "$or" else all_of).append(f"({joined})")
    return ([f"({' OR '.join(any_of)})"] if any_of else []) + all_of


def paginate(
    conn: Connection, query: dict, config: Config, *, select: str, source: str,
    where: list[str], params: dict, order_first: tuple[str, ...] = (),
) -> tuple[list, dict, dict]:
    """Returns (rows, meta, links). `where` must already carry the tenant scope."""
    params, where = dict(params), list(where)
    page = min(query["page"], 10**9) if query["page"] and query["page"] >= 1 else 1
    limit = query["limit"]
    if limit is not None and limit < -1:
        limit = None  # a negative size is not a size: use the default
    counter_only = limit == 0
    if not counter_only:
        limit = config.default_limit if limit in (None, -1) else min(limit, config.max_limit)

    sort_by = [
        order for order in query["sortBy"] or []
        if order[0] in config.sortable and order[1] in ("ASC", "DESC")
    ] or [list(order) for order in config.default_sort]

    where += _filters(query, config, params)

    requested = query["searchBy"]
    search_by = (
        [c for c in requested if c in config.searchable] if requested else list(config.searchable)
    )
    if query["search"] and search_by:
        params["search"] = f"%{query['search']}%"
        where.append(
            "(" + " OR ".join(
                f"CAST({config.columns[c]} AS text) ILIKE :search" for c in search_by
            ) + ")"
        )

    clause = f" FROM {source} WHERE " + " AND ".join(where)
    total = conn.execute(text(f"SELECT count(*){clause}"), params).scalar_one()
    rows = []
    if not counter_only:
        order = ", ".join(
            [*order_first, *(f"{config.columns[c]} {direction}" for c, direction in sort_by)])
        rows = conn.execute(
            text(f"SELECT {select}{clause} ORDER BY {order} LIMIT :_limit OFFSET :_offset"),
            {**params, "_limit": limit, "_offset": (page - 1) * limit},
        ).mappings().all()

    total_pages = 1 if counter_only else math.ceil(total / limit)
    meta = {
        "itemsPerPage": total if counter_only else limit,
        "totalItems": total,
        "currentPage": page,
        "totalPages": total_pages,
        "sortBy": sort_by,
    }
    if query["search"]:
        meta["search"], meta["searchBy"] = query["search"], search_by
    if query["filter"] is not None:
        meta["filter"] = query["filter"]

    options = f"&limit={limit}" + "".join(f"&sortBy={c}:{d}" for c, d in sort_by)
    if query["search"]:
        options += f"&search={query['search']}"
    if requested and search_by:
        options += "".join(f"&searchBy={c}" for c in search_by)
    if query["filter"] is not None:
        options += "&" + "&".join(
            f"filter.{name}={value}"
            for name, values in query["filter"].items()
            for value in (values if isinstance(values, list) else [values])
        )

    def link(number: int) -> str:
        return query["path"] + quote(f"?page={number}{options}", safe=_URL_SAFE)

    links = {
        "first": None if page == 1 else link(1),
        "previous": None if page - 1 < 1 else link(page - 1),
        "current": link(page),
        "next": None if page + 1 > total_pages else link(page + 1),
        "last": None if page == total_pages or not total else link(total_pages),
    }
    return rows, meta, links
