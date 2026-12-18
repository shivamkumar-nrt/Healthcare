"""Port of blood-bank-reports.{service,query,csv}.ts."""

import json
import re
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from sqlalchemy.engine import Engine

from app.core import jsdate
from app.core.blood_bank import core, db, http
from app.core.blood_bank.constants import BLOOD_GROUPS
from app.common.filters.errors import not_found
from app.common.pipes.pagination import Config
from app.modules.blood_bank_reports.entity.blood_bank_reports_datasets_entity import DATASETS, NOW_UTC, plain, quote
from app.modules.blood_bank_reports.repository import blood_bank_reports_repository as repo
from app.modules.blood_bank_reports.entity.blood_bank_reports_entity import (
    DONOR_PHI, EXPORT_ROW_CAP, MAX_LIMIT, PATIENT_PHI, QUERY_FILTERS, SETTING_LABELS)
from app.modules.blood_bank_reports.entity.blood_bank_reports_registry_entity import REPORTS, sql

# --- query ------------------------------------------------------------------

def _timestamp(value: datetime) -> str:
    value = value.astimezone(UTC)
    return f"{value:%Y-%m-%d %H:%M:%S}.{value.microsecond // 1000:03d}"


def date_bounds(start: str | None, end: str | None) -> tuple[str | None, str | None]:
    """validateReportDateRange: (from, exclusive to) as UTC wall-clock text."""
    def boundary(value, label):
        parsed = jsdate.parse(value)
        if not parsed:
            raise http.bad_request(f'"{label}" is not a valid date')
        return parsed

    lower = boundary(start, "from") if start else None
    upper = None
    if end:
        day_only = re.fullmatch(r"\d{4}-\d{2}-\d{2}", end, re.ASCII)
        upper = boundary(end, "to") + (timedelta(days=1) if day_only
                                       else timedelta(milliseconds=1))
    if lower and upper and lower >= upper:
        raise http.bad_request('"from" must not be after "to"')
    return (_timestamp(lower) if lower else None), (_timestamp(upper) if upper else None)


def build_clauses(definition, dataset, filters, tenant_id, settings) -> tuple[list, dict]:
    """(WHERE fragments in `alias.property` form, their parameters)."""
    clauses = [sql(f"{dataset['alias']}.tenantId = :tenantId", tenantId=tenant_id)]
    for key in QUERY_FILTERS:
        value = filters.get(key)
        if value is None or value == "":
            continue
        columns = dataset["filters"].get(key)
        if not columns:
            raise http.bad_request(
                f'Filter "{key}" is not supported by the "{definition["key"]}" report')
        condition = " OR ".join(f"{c} = :f_{key}" for c in columns)
        clauses.append(sql(f"({condition})" if len(columns) > 1 else condition,
                           **{f"f_{key}": value}))
    within = filters.get("withinDays")
    if within is not None and not definition.get("uses_within_days"):
        raise http.bad_request(
            f'Filter "withinDays" is not supported by the "{definition["key"]}" report')
    lower, upper = date_bounds(filters.get("from"), filters.get("to"))
    column = dataset["date_column"]
    if lower:
        clauses.append(sql(f"{column} >= :range_from", range_from=lower))
    if upper:
        clauses.append(sql(f"{column} < :range_to", range_to=upper))
    if not lower and not upper and definition.get("month_default"):
        clauses.append(sql(f"{column} >= date_trunc('month', {NOW_UTC})"))
    params = {}
    for need in definition.get("needs", ()):
        value = (settings or {}).get(need)
        if value is None:
            raise http.bad_request(
                f"{SETTING_LABELS[need]} is not configured. Set it in the Blood Bank settings"
                " before running this report")
        params[need] = value
    if definition.get("uses_within_days"):
        params["withinDays"] = 7 if within is None else within
    clauses += definition.get("presets", [])
    for clause in clauses:
        params.update(clause["params"])
    return [clause["sql"] for clause in clauses], params


def _uses(alias: str, fragments) -> bool:
    return any(re.search(rf"\b{alias}\.", f) for f in fragments)


def joins_for(dataset, fragments, include_eager: bool) -> list[dict]:
    needed = {j["alias"] for j in dataset["joins"]
              if _uses(j["alias"], fragments) or (include_eager and not j["lazy"])}
    changed = True
    while changed:
        changed = False
        for join in dataset["joins"]:
            if join["alias"] not in needed:
                continue
            for other in dataset["joins"]:
                if (other["alias"] not in needed and other["alias"] != join["alias"]
                        and _uses(other["alias"], [join["on"]])):
                    needed.add(other["alias"])
                    changed = True
    return [j for j in dataset["joins"] if j["alias"] in needed]


def _source(dataset, joins) -> str:
    """FROM clause. Like TypeORM, a join never sees a soft-deleted row."""
    parts = [f"{dataset['table']} {dataset['alias']}"]
    for j in joins:
        parts.append(f"LEFT JOIN {j['table']} {j['alias']} ON ({quote(j['on'])})"
                     f' AND {j["alias"]}."deletedAt" IS NULL')
    return " ".join(parts)


def _where(dataset, fragments) -> list[str]:
    deleted = [f'{dataset["alias"]}."deletedAt" IS NULL'] if dataset["soft_delete"] else []
    return [f"({quote(f)})" for f in fragments] + deleted


# --- values -----------------------------------------------------------------

def _scalar(value):
    if value is None or isinstance(value, (str, int, float)):
        return value
    if isinstance(value, datetime):
        return db.iso(value)
    if isinstance(value, (dict, list)):
        return json.dumps(value, separators=(",", ":"))
    return str(value)


def _metric(value, decimals: int):
    if value is None:
        return None
    if not isinstance(value, (int, float, Decimal)):
        return _scalar(value)
    factor = 10 ** decimals
    return plain(int(float(value) * factor + 0.5) / factor)  # no metric is negative


# --- running ----------------------------------------------------------------

def _definition(key: str) -> dict:
    found = REPORTS.get(key)
    if not found:
        raise not_found("Report not found")
    return found


def _meta(definition, columns) -> dict:
    return {"key": definition["key"], "label": definition["label"], "group": definition["group"],
            "type": "aggregate" if definition.get("aggregate") else "detail",
            "columns": [{"key": c["key"], "label": c["label"]} for c in columns]}


def _detail(conn, definition, dataset, fragments, params, query, access, default_limit,
            max_limit):
    wanted = dataset["columns"]
    if definition.get("columns"):
        by_key = {c["key"]: c for c in wanted}
        wanted = [by_key[k] for k in definition["columns"]]
    columns = [c for c in wanted if not c["phi"] or access[c["phi"]]]

    joins = joins_for(dataset, fragments, True)
    alias = dataset["alias"]
    aliases = {"": alias, **{j["property"]: j["alias"] for j in dataset["joins"]}}
    paths = list(dict.fromkeys(c["reads"] for c in columns))
    selected = []
    for index, path in enumerate(paths):
        relation, _, name = path.rpartition(".")
        selected.append(f'{aliases[relation]}."{name}" AS "v{index}"')

    sort_by = [o for o in query["sortBy"] or []
               if o[0] in dataset["sortable"] and o[1] in ("ASC", "DESC")]
    sort_by = sort_by or [list(dataset["default_sort"])]
    sql_columns = {n: f'{alias}."{n}"' for n in (*dataset["sortable"], *dataset["searchable"])}
    sortable = dataset["sortable"]
    tie = bool(joins)  # TypeORM's two-step paging over joins breaks ties by id
    if tie:
        sql_columns["__id"] = f"{alias}.id"
        sortable = (*sortable, "__id")
        sort_by = [*sort_by, ["__id", "ASC"]]
    config = Config(columns=sql_columns, sortable=sortable, searchable=dataset["searchable"],
                    default_sort=(dataset["default_sort"],), default_limit=default_limit,
                    max_limit=max_limit)
    found, meta, links = repo.paginate_detail(
        conn, {**query, "sortBy": sort_by}, config, select=", ".join(selected),
        source=_source(dataset, joins), where=_where(dataset, fragments), params=params)
    if tie:
        meta["sortBy"] = meta["sortBy"][:-1]
        links = {k: v and v.replace("&sortBy=__id:ASC", "") for k, v in links.items()}

    now = db.now()
    data = []
    for item in found:
        values = {path: db.read_value(path.rpartition(".")[2], item[f"v{i}"])
                  for i, path in enumerate(paths)}
        data.append({c["key"]: c["compute"](values[c["reads"]], now) if c["compute"]
                     else _scalar(values[c["reads"]]) for c in columns})
    return data, {**meta, "report": _meta(definition, columns)}, links


def _aggregate(conn, definition, dataset, fragments, params, query, settings, limit, path):
    spec = definition["aggregate"]
    dimensions, metrics = spec["dimensions"], spec["metrics"]
    fields = [*dimensions, *metrics]
    page = max(query["page"] or 1, 1)
    sortable = {f["key"] for f in fields}
    requested = next((o for o in query["sortBy"] or [] if o[0] in sortable), None)
    order_key, direction = (
        (requested[0], "ASC" if requested[1] == "ASC" else "DESC") if requested else spec["order"])

    joins = joins_for(dataset, [*fragments, *(f["expr"] for f in fields)], False)
    select = ", ".join(f'{quote(f["expr"])} AS "{f["key"]}"' for f in fields)
    # TypeORM keys its ORDER BY by column, so a later dimension entry wins the direction.
    order = {order_key: direction, **{d["key"]: "ASC" for d in dimensions}}
    order_sql = ", ".join(f'"{key}" {way}' for key, way in order.items())
    critical = spec.get("critical_stock", False)
    group = ", ".join(quote(d["expr"]) for d in dimensions)
    page_clause = None if critical else f" LIMIT {int(limit)} OFFSET {int((page - 1) * limit)}"
    raw = repo.run_aggregate(conn, select, _source(dataset, joins),
                             " AND ".join(_where(dataset, fragments)), group, order_sql,
                             page_clause, params)

    data = []
    for item in raw:
        row = {d["key"]: _scalar(item[d["key"]]) for d in dimensions}
        row.update({m["key"]: _metric(item[m["key"]], m["decimals"]) for m in metrics})
        data.append(row)
    total = int(raw[0]["__total"]) if raw else (page - 1) * limit

    columns = fields
    if critical:
        threshold = (settings or {}).get("criticalStockThreshold")
        available = {r["bloodGroup"]: r["available"] for r in data}
        data = [{"bloodGroup": g, "available": available.get(g, 0), "threshold": threshold,
                 "critical": True}
                for g in BLOOD_GROUPS
                if threshold is not None and available.get(g, 0) < threshold]
        columns = [{"key": "bloodGroup", "label": "Blood group"},
                   {"key": "available", "label": "Available"},
                   {"key": "threshold", "label": "Critical threshold"},
                   {"key": "critical", "label": "Critical"}]
        total = len(data)

    effective = max(len(data), 1) if critical else limit
    meta = {
        "itemsPerPage": effective, "totalItems": total,
        "currentPage": 1 if critical else page,
        "totalPages": max(-(-total // effective), 1),
        "sortBy": [[order_key, direction]], "searchBy": [], "search": "", "select": [],
        "filter": {}, "report": _meta(definition, columns),
    }
    return data, meta, {"current": path}


def _execute(conn, ctx: core.Ctx, definition, query, filters, *, export: bool, path: str):
    dataset = DATASETS[definition["dataset"]]
    access = {
        "donor": core.has_permission(conn, ctx.user_id, ctx.user_type, ctx.tenant_id, DONOR_PHI),
        "patient": core.has_permission(conn, ctx.user_id, ctx.user_type, ctx.tenant_id,
                                       PATIENT_PHI),
    }
    settings = core.get_settings(conn, ctx.tenant_id) if definition.get("needs") else None
    fragments, params = build_clauses(definition, dataset, filters, ctx.tenant_id, settings)
    max_limit = EXPORT_ROW_CAP if export else MAX_LIMIT
    default_limit = EXPORT_ROW_CAP if export else 50
    if definition.get("aggregate"):
        limit = min(default_limit if query["limit"] is None else query["limit"], max_limit)
        return _aggregate(conn, definition, dataset, fragments, params, query, settings, limit,
                          path)
    return _detail(conn, definition, dataset, fragments, params, query, access, default_limit,
                   max_limit)


def run(engine: Engine, ctx: core.Ctx, key: str, query: dict, filters: dict, path: str):
    definition = _definition(key)
    with engine.connect() as conn:
        return _execute(conn, ctx, definition, query, filters, export=False, path=path)


# --- CSV --------------------------------------------------------------------

_FORMULA = re.compile(r"[=+\-@\t\r]")


def csv_cell(value) -> str:
    """Spreadsheets run a cell that starts like a formula, so such text is defused;
    real numbers are data."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return str(value)
    value = value if isinstance(value, str) else json.dumps(value, separators=(",", ":"))
    if _FORMULA.match(value):
        value = f"'{value}"
    if re.search(r'[",\r\n]', value):
        return '"' + value.replace('"', '""') + '"'
    return value


def build_csv(headers: list, rows: list) -> str:
    return "\r\n".join(",".join(csv_cell(c) for c in row) for row in [headers, *rows]) + "\r\n"


def export_csv(engine: Engine, ctx: core.Ctx, key: str, query: dict, filters: dict,
               path: str) -> dict:
    definition = _definition(key)
    limit = min(EXPORT_ROW_CAP if query["limit"] is None else query["limit"], EXPORT_ROW_CAP)
    with engine.connect() as conn:
        data, meta, _ = _execute(conn, ctx, definition, {**query, "page": 1, "limit": limit},
                                 filters, export=True, path=path)
    columns = meta["report"]["columns"]
    content = build_csv([c["label"] for c in columns],
                        [[row.get(c["key"]) for c in columns] for row in data])
    truncated = meta["totalItems"] > len(data)
    # Written before the file leaves: an export that cannot be recorded is not served.
    with engine.begin() as conn:
        core.audit(conn, ctx, "EXPORT", "blood_bank_report", definition["key"], None,
                   {"reportKey": definition["key"], "format": "csv", "rowCount": len(data),
                    "truncated": truncated, "filters": filters})
    return {"fileName": f"blood-bank-{definition['key']}-{datetime.now(UTC).date()}.csv",
            "csv": content, "truncated": truncated}
