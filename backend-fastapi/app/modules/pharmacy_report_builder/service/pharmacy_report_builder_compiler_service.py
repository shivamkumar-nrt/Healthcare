"""pharmacy.report-builder.ts: a client's structured spec in, a parameterised query out.

Nothing the client sends reaches the query text: datasets, fields and operators come from the
registry, every value is a bound parameter, and the tenant predicate is added here.
"""

import json
import math
import re
from datetime import date, datetime, timezone

from app.common.filters.errors import bad_request, forbidden
from app.modules.pharmacy_report_builder.entity import pharmacy_report_builder_registry_entity as registry

LIMITS = {"maxRangeDays": 366, "maxColumns": 25, "maxGroupBy": 5, "maxFilters": 10,
          "maxAggregates": 10, "maxSort": 3, "maxInValues": 50, "maxStringValue": 200,
          "defaultScreenRows": 200, "maxScreenRows": 1000, "maxExportRows": 50000}

_UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.I)
_ISO_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_NUMERIC_STRING = re.compile(r"^-?\d{1,15}(\.\d{1,6})?$")
_AGGREGATE_LABELS = {"count": "Count", "countDistinct": "Distinct count", "sum": "Sum",
                     "avg": "Average", "min": "Min", "max": "Max"}
MISSING = object()


def aggregate_key(aggregate: dict) -> str:
    return f"{aggregate['fn']}__{'all' if aggregate['field'] == '*' else aggregate['field']}"


def _typeof(value) -> str:
    if value is MISSING:
        return "undefined"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, (int, float)):
        return "number"
    return "string" if isinstance(value, str) else "object"


def quote_key(value) -> str:
    """A client key echoed back safely in a message."""
    text = value if isinstance(value, str) else _typeof(value)
    return json.dumps(text[:60], ensure_ascii=False)


def _js_number(value):
    if isinstance(value, float) and value.is_integer() and abs(value) < 1e15:
        return int(value)
    return value


def _is_number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) \
        and math.isfinite(value)


def is_iso_date(value) -> bool:
    if not isinstance(value, str) or not _ISO_DATE.match(value):
        return False
    try:
        return date.fromisoformat(value).isoformat() == value
    except ValueError:
        return False


def inclusive_days(start: str, end: str) -> int:
    return (date.fromisoformat(end) - date.fromisoformat(start)).days + 1


def _string_array(value, name: str, maximum: int) -> list:
    if value is None or value is MISSING:
        return []
    if not isinstance(value, list):
        raise bad_request(f"{name} must be a list.")
    if len(value) > maximum:
        raise bad_request(f"At most {maximum} {name} are allowed.")
    out: list = []
    for entry in value:
        if not isinstance(entry, str):
            raise bad_request(f"{name} must be field keys.")
        if entry in out:
            raise bad_request(f"{quote_key(entry)} is listed twice in {name}.")
        out.append(entry)
    return out


def _check_field(dataset: dict, key, role: str) -> dict:
    field = registry.find_field(dataset, key)
    if not field:
        raise bad_request(f'Unknown field {quote_key(key)} for {role} on dataset'
                          f' "{dataset["key"]}".')
    if field["sensitivity"] == "phi":
        raise bad_request(f"Field {quote_key(key)} is not available in the report builder.")
    return field


def _check_scalar(field: dict, value, key: str):
    kind = field["type"]
    if kind == "number":
        if _is_number(value):
            return value
        if isinstance(value, str) and _NUMERIC_STRING.match(value):
            return _js_number(float(value))
        raise bad_request(f"Filter on {quote_key(key)} needs a number.")
    if kind == "date":
        if is_iso_date(value):
            return value
        raise bad_request(f"Filter on {quote_key(key)} needs a date (YYYY-MM-DD).")
    if kind == "enum":
        if isinstance(value, str) and value in (field["enumValues"] or ()):
            return value
        raise bad_request(f"Filter on {quote_key(key)} needs one of its listed values.")
    if isinstance(value, str) and 0 < len(value) <= LIMITS["maxStringValue"]:
        return value
    raise bad_request(f"Filter on {quote_key(key)} needs text of 1-{LIMITS['maxStringValue']}"
                      " characters.")


def _check_filter_value(field: dict, flt: dict):
    op, value, key = flt["op"], flt["value"], flt["field"]
    if op in ("isNull", "notNull"):
        if value is not MISSING and value is not None:
            raise bad_request(f'Filter "{op}" on {quote_key(key)} takes no value.')
        return MISSING
    if op == "between":
        if not isinstance(value, list) or len(value) != 2:
            raise bad_request(f'Filter "between" on {quote_key(key)} needs exactly two values.')
        low, high = _check_scalar(field, value[0], key), _check_scalar(field, value[1], key)
        if low > high:
            raise bad_request(f'Filter "between" on {quote_key(key)} has its bounds reversed.')
        return [low, high]
    if op in ("in", "notIn"):
        if not isinstance(value, list) or not value or len(value) > LIMITS["maxInValues"]:
            raise bad_request(f'Filter "{op}" on {quote_key(key)} needs 1-'
                              f'{LIMITS["maxInValues"]} values.')
        return [_check_scalar(field, entry, key) for entry in value]
    if op in ("contains", "startsWith") and field["type"] != "string":
        raise bad_request(f'Filter "{op}" needs a text field.')
    return _check_scalar(field, value, key)


def normalize(spec, mode: str = "screen") -> dict:
    """Structural and registry validation, with no knowledge of who is asking."""
    if not isinstance(spec, dict):
        raise bad_request("A report spec is required.")
    dataset = registry.find_dataset(spec.get("dataset", MISSING))
    if not dataset:
        raise bad_request(f"Unknown dataset {quote_key(spec.get('dataset', MISSING))}.")

    columns = _string_array(spec.get("columns"), "columns", LIMITS["maxColumns"])
    group_by = _string_array(spec.get("groupBy"), "group-by fields", LIMITS["maxGroupBy"])
    for key in columns:
        _check_field(dataset, key, "columns")
    for key in group_by:
        if not _check_field(dataset, key, "group-by")["groupable"]:
            raise bad_request(f"Field {quote_key(key)} cannot be grouped by.")

    raw_aggregates = spec.get("aggregates")
    raw_aggregates = [] if raw_aggregates is None else raw_aggregates
    if not isinstance(raw_aggregates, list):
        raise bad_request("aggregates must be a list.")
    if len(raw_aggregates) > LIMITS["maxAggregates"]:
        raise bad_request(f"At most {LIMITS['maxAggregates']} aggregates are allowed.")
    aggregates: list = []
    for raw in raw_aggregates:
        if not isinstance(raw, dict):
            raise bad_request("Each aggregate needs a field and a function.")
        fn = raw.get("fn", MISSING)
        if not isinstance(fn, str) or fn not in registry.AGGREGATE_FNS:
            raise bad_request(f"Unknown aggregate function {quote_key(fn)}.")
        if raw.get("field") == "*":
            if fn != "count":
                raise bad_request('Only "count" can be applied to all rows.')
        else:
            field = _check_field(dataset, raw.get("field", MISSING), "aggregates")
            if fn not in field["aggregates"]:
                raise bad_request(f'Aggregate "{fn}" is not allowed on'
                                  f' {quote_key(raw.get("field"))}.')
        aggregate = {"field": raw.get("field"), "fn": fn}
        if any(aggregate_key(entry) == aggregate_key(aggregate) for entry in aggregates):
            raise bad_request(f"Aggregate {quote_key(aggregate_key(aggregate))} is listed"
                              " twice.")
        aggregates.append(aggregate)

    grouped = bool(group_by) or bool(aggregates)
    if grouped:
        for key in columns:
            if key not in group_by:
                raise bad_request("In a grouped report every column must be grouped or"
                                  f" aggregated; {quote_key(key)} is neither.")
    elif not columns:
        raise bad_request("Choose at least one column.")

    raw_filters = spec.get("filters")
    raw_filters = [] if raw_filters is None else raw_filters
    if not isinstance(raw_filters, list):
        raise bad_request("filters must be a list.")
    if len(raw_filters) > LIMITS["maxFilters"]:
        raise bad_request(f"At most {LIMITS['maxFilters']} filters are allowed.")
    filters: list = []
    for raw in raw_filters:
        if not isinstance(raw, dict):
            raise bad_request("Each filter needs a field and an operator.")
        field = _check_field(dataset, raw.get("field", MISSING), "filters")
        op = raw.get("op", MISSING)
        if not isinstance(op, str) or op not in registry.FILTER_OPS \
                or op not in field["filterOps"]:
            raise bad_request(f"Operator {quote_key(op)} is not allowed on"
                              f' {quote_key(raw.get("field"))}.')
        flt = {"field": raw["field"], "op": op, "value": raw.get("value", MISSING)}
        value = _check_filter_value(field, flt)
        filters.append({"field": flt["field"], "op": op} if value is MISSING
                       else {**flt, "value": value})

    output_keys = group_by if grouped else columns
    aggregate_keys = [aggregate_key(a) for a in aggregates]
    raw_sort = spec.get("sort")
    raw_sort = [] if raw_sort is None else raw_sort
    if not isinstance(raw_sort, list):
        raise bad_request("sort must be a list.")
    if len(raw_sort) > LIMITS["maxSort"]:
        raise bad_request(f"At most {LIMITS['maxSort']} sort keys are allowed.")
    sort: list = []
    for raw in raw_sort:
        if not isinstance(raw, dict):
            raise bad_request("Each sort needs a field and a direction.")
        if raw.get("dir") not in ("asc", "desc"):
            raise bad_request('Sort direction must be "asc" or "desc".')
        has_field, has_agg = raw.get("field") is not None, raw.get("aggAlias") is not None
        if has_field == has_agg:
            raise bad_request("Each sort names exactly one field or aggregate.")
        if has_field:
            if not isinstance(raw["field"], str) or raw["field"] not in output_keys:
                raise bad_request(f"Sort field {quote_key(raw['field'])} is not a column of"
                                  " this report.")
            sort.append({"field": raw["field"], "dir": raw["dir"]})
        else:
            if not isinstance(raw["aggAlias"], str) or raw["aggAlias"] not in aggregate_keys:
                raise bad_request(f"Sort aggregate {quote_key(raw['aggAlias'])} is not in"
                                  " this report.")
            sort.append({"aggAlias": raw["aggAlias"], "dir": raw["dir"]})

    date_from, date_to = spec.get("dateFrom"), spec.get("dateTo")
    if not is_iso_date(date_from) or not is_iso_date(date_to):
        raise bad_request("A date range (YYYY-MM-DD) is required.")
    if date_from > date_to:
        raise bad_request("The start date is after the end date.")
    if inclusive_days(date_from, date_to) > LIMITS["maxRangeDays"]:
        raise bad_request(f"The date range can cover at most {LIMITS['maxRangeDays']} days.")

    limit = LIMITS["defaultScreenRows"]
    given = spec.get("limit")
    if mode != "export" and given is not None:
        if not isinstance(given, (int, float)) or isinstance(given, bool) \
                or not float(given).is_integer() or given < 1 or given > LIMITS["maxScreenRows"]:
            raise bad_request(f"limit must be a whole number from 1 to"
                              f" {LIMITS['maxScreenRows']}.")
        limit = int(given)
    if mode == "export":
        limit = LIMITS["maxExportRows"]

    branch_id = spec.get("branchId")
    if branch_id is not None:
        if not isinstance(branch_id, str) or not _UUID.match(branch_id):
            raise bad_request("branchId must be a UUID.")
    return {"dataset": dataset["key"], "columns": columns, "filters": filters,
            "groupBy": group_by, "aggregates": aggregates, "sort": sort, "dateFrom": date_from,
            "dateTo": date_to, "limit": limit, **({"branchId": branch_id} if branch_id else {})}


def _touched(spec: dict) -> list:
    return [*spec["columns"], *spec["groupBy"], *(f["field"] for f in spec["filters"]),
            *(a["field"] for a in spec["aggregates"] if a["field"] != "*")]


def assert_cost_access(dataset: dict, spec: dict, allow_cost: bool) -> None:
    """A 403 rather than a silently dropped column."""
    if allow_cost:
        return
    for key in _touched(spec):
        found = registry.find_field(dataset, key)
        if found and found["sensitivity"] == "cost":
            raise forbidden(f"Field {quote_key(key)} shows purchase cost, which your role may"
                            " not see.")


def _date_text(expr: str) -> str:
    return f"TO_CHAR({expr}, 'YYYY-MM-DD')"


def _select_expr(field: dict) -> str:
    return _date_text(field["expr"]) if field["type"] == "date" else field["expr"]


def _aggregate_expr(dataset: dict, aggregate: dict) -> tuple:
    if aggregate["field"] == "*":
        return "COUNT(*)", "number", "Row count"
    field = registry.find_field(dataset, aggregate["field"])
    fn, expr = aggregate["fn"], field["expr"]
    label = f"{_AGGREGATE_LABELS[fn]} of {field['label']}"
    if fn == "count":
        return f"COUNT({expr})", "number", label
    if fn == "countDistinct":
        return f"COUNT(DISTINCT {expr})", "number", label
    if fn == "sum":
        return f"COALESCE(SUM({expr}), 0)", "number", label
    if fn == "avg":
        return f"ROUND(AVG({expr}), 2)", "number", label
    inner = f"{fn.upper()}({expr})"
    return (_date_text(inner) if field["type"] == "date" else inner), field["type"], label


def escape_like(value: str) -> str:
    return re.sub(r"[\\%_]", lambda m: "\\" + m[0], value)


def _filter_sql(field: dict, flt: dict, name: str, params: dict) -> str:
    expr, op = field["expr"], flt["op"]
    simple = {"eq": "=", "gt": ">", "gte": ">=", "lt": "<", "lte": "<="}
    if op in simple:
        params[name] = flt["value"]
        return f"{expr} {simple[op]} :{name}"
    if op == "neq":
        params[name] = flt["value"]
        return f"{expr} IS DISTINCT FROM :{name}"
    if op == "between":
        params[f"{name}a"], params[f"{name}b"] = flt["value"]
        return f"{expr} BETWEEN :{name}a AND :{name}b"
    if op == "in":
        params[name] = tuple(flt["value"])
        return f"{expr} IN :{name}"
    if op == "notIn":
        params[name] = tuple(flt["value"])
        return f"({expr} IS NULL OR {expr} NOT IN :{name})"
    if op == "contains":
        params[name] = f"%{escape_like(flt['value'])}%"
        return f"{expr} ILIKE :{name}"
    if op == "startsWith":
        params[name] = f"{escape_like(flt['value'])}%"
        return f"{expr} ILIKE :{name}"
    return f"{expr} IS NULL" if op == "isNull" else f"{expr} IS NOT NULL"


def compile_report(spec_input, tenant_id: str, branch_ids, allow_cost: bool, mode: str) -> dict:
    """Validate a spec for a caller and turn it into the pieces of one query."""
    if not tenant_id or not _UUID.match(str(tenant_id)):
        raise forbidden("A tenant is required to run a report.")
    spec = normalize(spec_input, mode)
    dataset = registry.find_dataset(spec["dataset"])
    assert_cost_access(dataset, spec, allow_cost)

    params: dict = {"tenantId": tenant_id}
    where = [f"({dataset['tenantPredicate']})", *(f"({p})" for p in dataset["fixedPredicates"])]
    if dataset["branchPredicate"]:
        if branch_ids is not None:
            if not branch_ids:
                where.append("(1 = 0)")
            else:
                params["branchIds"] = tuple(branch_ids)
                where.append(f"({dataset['branchPredicate']})")
    elif branch_ids is not None:
        raise forbidden(f'Dataset "{dataset["key"]}" is clinic-wide and needs clinic-wide'
                        " access.")
    if dataset["dateField"]:
        params["dateFrom"], params["dateTo"] = spec["dateFrom"], spec["dateTo"]
        where.append(f"({dataset['dateField']['expr']} BETWEEN :dateFrom AND :dateTo)")
    default = dataset["defaultFilter"]
    if default and not any(f["field"] == default["field"] for f in spec["filters"]):
        params["d0"] = default["value"]
        where.append(f"({registry.find_field(dataset, default['field'])['expr']} = :d0)")
    for index, flt in enumerate(spec["filters"]):
        field = registry.find_field(dataset, flt["field"])
        where.append(f"({_filter_sql(field, flt, f'f{index}', params)})")

    grouped = bool(spec["groupBy"]) or bool(spec["aggregates"])
    columns, selects = [], []
    for index, key in enumerate(spec["groupBy"] if grouped else spec["columns"]):
        field = registry.find_field(dataset, key)
        selects.append((_select_expr(field), f"c{index}"))
        columns.append({"key": key, "label": field["label"], "type": field["type"],
                        "sqlAlias": f"c{index}"})
    for index, aggregate in enumerate(spec["aggregates"]):
        expr, kind, label = _aggregate_expr(dataset, aggregate)
        selects.append((expr, f"a{index}"))
        columns.append({"key": aggregate_key(aggregate), "label": label, "type": kind,
                        "sqlAlias": f"a{index}"})

    def alias_of(sort: dict) -> str:
        wanted = sort.get("field") if "field" in sort else sort["aggAlias"]
        return next(c["sqlAlias"] for c in columns if c["key"] == wanted)

    order = [{"alias": alias_of(s), "dir": "ASC" if s["dir"] == "asc" else "DESC"}
             for s in spec["sort"]] or [{"alias": columns[0]["sqlAlias"], "dir": "ASC"}]
    return {"dataset": dataset, "columns": columns, "selects": selects, "where": where,
            "params": params,
            "groupBy": [registry.find_field(dataset, k)["expr"] for k in spec["groupBy"]],
            "orderBy": order, "limit": spec["limit"], "fetchLimit": spec["limit"] + 1,
            "period": {"from": spec["dateFrom"], "to": spec["dateTo"]}}


def _cell(column: dict, value):
    if value is None:
        return None
    if column["type"] == "number":
        try:
            parsed = float(value)
        except (TypeError, ValueError):
            return None
        return _js_number(parsed) if math.isfinite(parsed) else None
    if isinstance(value, datetime):
        return value.astimezone(timezone.utc).date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    return str(value)


def shape_rows(compiled: dict, raw: list) -> tuple:
    """Driver rows to client rows keyed by field or aggregate key, typed."""
    truncated = len(raw) > compiled["limit"]
    rows = [{c["key"]: _cell(c, entry[c["sqlAlias"]]) for c in compiled["columns"]}
            for entry in raw[:compiled["limit"]]]
    return rows, truncated


def escape_csv_cell(value) -> str:
    """One cell, safe to open in a spreadsheet: a leading `= + - @` is shown, not run."""
    if value is None:
        return ""
    if isinstance(value, (int, float)):
        return str(value)
    text = value
    if re.match(r"^[=+\-@\t\r]", text):
        text = "'" + text
    if re.search(r'[",\r\n]', text):
        text = '"' + text.replace('"', '""') + '"'
    return text


def to_csv(columns: list, rows: list) -> str:
    lines = [",".join(escape_csv_cell(c["label"]) for c in columns)]
    for row in rows:
        lines.append(",".join(escape_csv_cell(row.get(c["key"])) for c in columns))
    return "\r\n".join(lines)

