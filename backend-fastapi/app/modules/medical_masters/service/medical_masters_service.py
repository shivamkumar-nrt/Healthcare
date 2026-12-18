"""Medical masters. Port of medical-masters.service.ts."""

import logging
import math
import unicodedata
from datetime import UTC
from urllib.parse import urlencode

from fastapi import Request
from sqlalchemy.engine import Engine

from app.core import dto, tabular
from app.core.activity import log_activity
from app.common.filters.errors import ApiError, bad_request, not_found
from app.core.tabular import row_error_message
from app.common.guards.permissions import assert_permission
from app.common.interceptors.response import iso_utc
from app.modules.medical_masters.repository import medical_masters_repository as repo
from app.modules.medical_masters.dto.medical_masters_dto import DIAGNOSIS_FIELDS, NAMED_FIELDS
from app.modules.medical_masters.entity.medical_masters_entity import (FEATURES, NAMED, OWN_DIAGNOSIS, NAMED_COLUMNS,
                                                PERMISSION_PREFIX, PUNCTUATION, RESOURCES)

logger = logging.getLogger("klinivate")

def _view_time(value):
    """The view's columns are zoneless and NestJS reads them as server-local time."""
    return iso_utc(value.astimezone(UTC)) if value else None


def _diagnosis(row, source=None, time=iso_utc) -> dict:
    return {
        "id": str(row["id"]),
        "code": row["code"],
        "description": row["description"],
        "category": row["category"],
        "signs": row["signs"],
        "severeByDefinition": bool(row["severeByDefinition"]),
        "source": source or row["source"],
        "isActive": row["isActive"],
        "createdAt": time(row["createdAt"]),
        "updatedAt": time(row["updatedAt"]),
    }


def _named(row) -> dict:
    return {
        "id": str(row["id"]),
        "name": row["name"],
        "description": row["description"],
        "isActive": row["isActive"],
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def assert_import(engine: Engine, user, resource: str) -> None:
    """Import ticked for one master does not import another."""
    feature = FEATURES.get(resource)
    if feature:
        with engine.connect() as conn:
            assert_permission(conn, user.id, user.type,
                              f"{PERMISSION_PREFIX}{feature}:import", user.tenant_id)


def _log(conn, request, user, action, kind, entity_id, old=None, new=None):
    log_activity(conn, request, user, action, f"medical_master_{kind}", entity_id, old, new)


# ── Diagnoses ────────────────────────────────────────────────────────────────

def list_diagnoses(engine: Engine, tenant_id: str, query: dict):
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_diagnoses(conn, query, tenant_id)
    return [_diagnosis(r, time=_view_time) for r in rows], meta, links


def get_diagnosis(engine: Engine, tenant_id: str, diagnosis_id: str) -> dict:
    with engine.connect() as conn:
        row = repo.find_diagnosis_view(conn, tenant_id, diagnosis_id)
    if not row:
        raise not_found("Diagnosis not found")
    return _diagnosis(row, time=_view_time)


def lookup_diagnoses(engine: Engine, tenant_id: str, search: str | None, limit: int) -> list:
    search = (search or "").strip().lower()
    with engine.connect() as conn:
        rows = repo.lookup_diagnoses(conn, tenant_id, search, limit)
    found = {}
    for row in rows:
        key = f"{row['code'].strip().lower()}::{row['description'].strip().lower()}"
        found.setdefault(key, _diagnosis(row, time=_view_time))
        if len(found) >= limit:
            break
    return list(found.values())


def _code_key(code: str) -> str:
    return code.strip().lower()


def _tenant_codes(conn, tenant_id) -> set[str]:
    return {_code_key(code) for code in repo.tenant_codes(conn, tenant_id)}


def default_icd_preview(engine: Engine, tenant_id: str) -> dict:
    with engine.connect() as conn:
        system = repo.system_diagnoses(conn)
        codes = _tenant_codes(conn, tenant_id)
    missing = [{"id": str(r["id"]), "code": r["code"], "description": r["description"]}
               for r in system if _code_key(r["code"]) not in codes]
    return {
        "totalSystemCount": len(system),
        "tenantAddedCount": len(system) - len(missing),
        "missingCount": len(missing),
        "items": missing,
    }


def import_default_diagnoses(engine: Engine, request: Request, user, ids: list) -> dict:
    selected = list(dict.fromkeys(ids))
    with engine.begin() as conn:
        system = repo.system_diagnoses_by_ids(conn, selected)
        if not system:
            raise bad_request("No valid default diagnosis ICDs selected")
        codes = _tenant_codes(conn, user.tenant_id)
        saved = [
            repo.import_default_diagnosis(conn, user.tenant_id, r["code"], r["description"])
            for r in system if _code_key(r["code"]) not in codes
        ]
    items = [_diagnosis(row, "custom") for row in saved]
    with engine.begin() as conn:
        for item in items:
            _log(conn, request, user, "CREATE", "diagnosis", item["id"], new=item)
    return {"importedCount": len(items), "skippedCount": len(selected) - len(items),
            "items": items}


def _own_diagnosis(conn, tenant_id, diagnosis_id):
    row = repo.find_own_diagnosis(conn, tenant_id, diagnosis_id)
    if not row:
        raise not_found("Diagnosis not found")
    return row


def _code(value: str) -> str:
    code = value.strip().upper()
    if not code:
        raise bad_request("Diagnosis code is required.")
    return code


def _description(value: str) -> str:
    description = value.strip()
    if not description:
        raise bad_request("Diagnosis description is required.")
    return description


def _assert_code_available(conn, tenant_id, code, exclude=None):
    if repo.system_code_exists(conn, code):
        raise bad_request("Diagnosis code already exists in the system catalog.")
    existing = repo.tenant_code_id(conn, tenant_id, code)
    if existing and str(existing) != exclude:
        raise bad_request("Diagnosis code already exists for this tenant.")


def create_diagnosis(engine: Engine, request: Request, user, body: dict) -> dict:
    code, description = _code(body["code"]), _description(body["description"])
    active = body.get("isActive")
    with engine.begin() as conn:
        _assert_code_available(conn, user.tenant_id, code)
        row = repo.insert_own_diagnosis(conn, user.tenant_id, code, description,
                                        True if active is None else active)
        result = _diagnosis(row, "custom")
        _log(conn, request, user, "CREATE", "diagnosis", result["id"], new=result)
    return result


def update_diagnosis(engine: Engine, request: Request, user, diagnosis_id: str,
                     body: dict) -> dict:
    with engine.begin() as conn:
        row = _own_diagnosis(conn, user.tenant_id, diagnosis_id)
        previous = _diagnosis(row, "custom")
        code = _code(body["code"])
        if code != row["code"]:
            _assert_code_available(conn, user.tenant_id, code, str(row["id"]))
        active = body.get("isActive")
        values = {"code": code, "description": _description(body["description"]),
                  "isActive": row["isActive"] if active is None else active}
        result = _diagnosis(
            _save(conn, "tenant_diagnosis_master", row, values, OWN_DIAGNOSIS), "custom")
        _log(conn, request, user, "UPDATE", "diagnosis", result["id"], previous, result)
    return result


def _save(conn, table: str, row, values: dict, returning: str):
    return repo.save(conn, table, row, values, returning)


def delete_diagnosis(engine: Engine, request: Request, user, diagnosis_id: str) -> dict:
    with engine.begin() as conn:
        row = _own_diagnosis(conn, user.tenant_id, diagnosis_id)
        result = _diagnosis(row, "custom")
        repo.delete_own_diagnosis(conn, diagnosis_id, user.tenant_id)
        _log(conn, request, user, "DELETE", "diagnosis", result["id"], result, result)
    return result


# ── Named masters ────────────────────────────────────────────────────────────
# `resource` is always a key of NAMED, so the table names below are fixed text.

def _tables(resource: str) -> tuple[str, str]:
    suffix = NAMED[resource][1]
    return f"system_{suffix}_master", f"tenant_{suffix}_master"


def _find(conn, table: str, entry_id: str, tenant_id: str | None = None):
    return repo.find_named(conn, table, entry_id, tenant_id)


def _collation_key(value: str):
    """localeCompare's order: punctuation, digits, then letters; accents break ties."""
    primary, accents = [], []
    for char in unicodedata.normalize("NFKD", value):
        if unicodedata.combining(char):
            accents.append(char)
        elif char in PUNCTUATION:
            primary.append((0, PUNCTUATION.index(char)))
        elif char.isdigit():
            primary.append((1, ord(char)))
        elif char.isalpha():
            primary.append((2, ord(char)))
        else:
            primary.append((0, len(PUNCTUATION) + ord(char)))
    return primary, accents


def _links(path: str, page: int, limit: int, total_pages: int, query: dict) -> dict:
    def link(number: int) -> str:
        pairs = [("page", number), ("limit", limit)]
        if query["search"]:
            pairs.append(("search", query["search"]))
        pairs += [("sortBy", f"{c}:{d}") for c, d in query["sortBy"] or []]
        for key, value in (query["filter"] or {}).items():
            pairs += [(f"filter.{key}", v) for v in (value if isinstance(value, list) else [value])]
        # URLSearchParams leaves *-._ alone and encodes ~.
        return path + "?" + urlencode(pairs, safe="*").replace("~", "%7E")

    return {
        "first": link(1),
        "previous": link(page - 1) if page > 1 else None,
        "current": link(page),
        "next": link(page + 1) if page < total_pages else None,
        "last": link(total_pages),
    }


def list_named(engine: Engine, tenant_id: str, resource: str, query: dict):
    system, own = _tables(resource)
    with engine.connect() as conn:
        rows = repo.list_named(conn, system, own, tenant_id)
    # The clinic's row takes the place of the system row with the same name.
    merged = {r["name"].strip().lower(): _named(r) for r in rows}

    search = (query["search"] or "").strip().lower()
    raw = (query["filter"] or {}).get("isActive")
    raw = raw[0] if isinstance(raw, list) else raw
    active = raw[4:].lower() == "true" if raw and raw.startswith("$eq:") else None
    limit = min(max(10 if query["limit"] is None else query["limit"], 1), 100)
    page = max(1 if query["page"] is None else query["page"], 1)
    column, direction = (query["sortBy"] or [["name", "ASC"]])[0]
    direction = "DESC" if direction == "DESC" else "ASC"

    def sort_value(item):
        if column == "isActive":
            return "1" if item["isActive"] else "0"
        if column in ("createdAt", "updatedAt"):
            return item[column]
        return item["name"].lower()

    found = [
        item for item in merged.values()
        if (active is None or item["isActive"] == active)
        and (not search or search in item["name"].lower()
             or search in (item["description"] or "").lower())
    ]
    found.sort(key=lambda i: _collation_key(sort_value(i)), reverse=direction == "DESC")

    total = len(found)
    total_pages = max(math.ceil(total / limit), 1)
    page = min(page, total_pages)
    meta = {
        "itemsPerPage": limit,
        "currentPage": page,
        "totalItems": total,
        "totalPages": total_pages,
        "sortBy": [[column, direction]],
        "searchBy": ["name", "description"],
        "select": [],
    }
    if query["search"] is not None:
        meta["search"] = query["search"]
    if query["filter"] is not None:
        meta["filter"] = query["filter"]
    return (found[(page - 1) * limit:page * limit], meta,
            _links(query["path"], page, limit, total_pages, query))


def get_named(engine: Engine, tenant_id: str, resource: str, entry_id: str) -> dict:
    system, own = _tables(resource)
    with engine.connect() as conn:
        row = _find(conn, own, entry_id, tenant_id) or _find(conn, system, entry_id)
    if not row:
        raise not_found("Medical master record not found")
    return _named(row)


def _name(value: str) -> str:
    name = value.strip()
    if not name:
        raise bad_request("Name is required.")
    return name


def _optional(value) -> str | None:
    return (value or "").strip() or None


def _by_name(conn, table: str, name: str, tenant_id: str | None = None):
    return repo.find_by_name(conn, table, name, tenant_id)


def _assert_name_available(conn, resource, tenant_id, name, exclude=None):
    system, own = _tables(resource)
    existing = _by_name(conn, own, name, tenant_id)
    if existing and str(existing) != exclude:
        raise bad_request("A record with this name already exists for the tenant.")
    if _by_name(conn, system, name):
        raise bad_request("A record with this name already exists in the system catalog.")


def _insert_named(conn, table, tenant_id, name, description, active):
    return repo.insert_named(conn, table, tenant_id, name, description, active)


def create_named(engine: Engine, request: Request, user, resource: str, body: dict) -> dict:
    name = _name(body["name"])
    active = body.get("isActive")
    with engine.begin() as conn:
        _assert_name_available(conn, resource, user.tenant_id, name)
        result = _named(_insert_named(
            conn, _tables(resource)[1], user.tenant_id, name,
            _optional(body.get("description")), True if active is None else active))
        _log(conn, request, user, "CREATE", NAMED[resource][0], result["id"], new=result)
    return result


def update_named(engine: Engine, request: Request, user, resource: str, entry_id: str,
                 body: dict) -> dict:
    system, own = _tables(resource)
    active = body.get("isActive")
    with engine.begin() as conn:
        row = _find(conn, own, entry_id, user.tenant_id)
        if row:
            previous = _named(row)
            name = _name(body["name"])
            values = {}
            if name.lower() != row["name"].strip().lower():
                _assert_name_available(conn, resource, user.tenant_id, name, str(row["id"]))
                values["name"] = name
            values["description"] = _optional(body.get("description"))
            values["isActive"] = row["isActive"] if active is None else active
            result = _named(_save(conn, own, row, values, NAMED_COLUMNS))
        else:
            # Editing a built-in row saves the clinic's own copy under the same name.
            built_in = _find(conn, system, entry_id)
            if not built_in:
                raise not_found("Medical master record not found")
            if _name(body["name"]).lower() != built_in["name"].strip().lower():
                raise bad_request(
                    "Built-in records cannot be renamed. Add a new record with the new name"
                    " and set this one to Inactive.")
            previous = _named(built_in)
            result = _named(_insert_named(
                conn, own, user.tenant_id, built_in["name"],
                _optional(body.get("description")),
                built_in["isActive"] if active is None else active))
        _log(conn, request, user, "UPDATE", NAMED[resource][0], result["id"], previous, result)
    return result


def delete_named(engine: Engine, request: Request, user, resource: str, entry_id: str) -> dict:
    system, own = _tables(resource)
    with engine.begin() as conn:
        row = _find(conn, own, entry_id, user.tenant_id)
        if not row:
            if _find(conn, system, entry_id):
                raise bad_request(
                    "Built-in records cannot be deleted. Set this one to Inactive instead.")
            raise not_found("Medical master record not found")
        result = _named(row)
        repo.delete_named(conn, own, entry_id, user.tenant_id)
        _log(conn, request, user, "DELETE", NAMED[resource][0], result["id"], result, result)
    return result


# ── Import ───────────────────────────────────────────────────────────────────

def import_template(resource: str, file_format: str | None) -> dict:
    if resource == "diagnoses":
        return tabular.build_template(
            file_format, "diagnosis-import-template", "Diagnoses",
            {"code": "I10-CUSTOM", "description": "Hypertension follow-up diagnosis",
             "isActive": True})
    return tabular.build_template(
        file_format, f"{resource}-import-template", "MedicalMasters",
        {"name": "Fever", "description": "Common clinical entry", "isActive": True})


def _import_row(engine, request, user, resource: str, row: dict) -> str:
    cell = lambda key: tabular.text_of(row.get(tabular.header_key(key), ""))
    active = cell("isActive").strip().lower()
    if resource == "diagnoses":
        body = {"code": cell("code"), "description": cell("description")}
        fields = DIAGNOSIS_FIELDS
    else:
        body = {"name": cell("name")}
        if cell("description").strip():
            body["description"] = cell("description").strip()
        fields = NAMED_FIELDS
    if active:
        body["isActive"] = active in ("true", "1", "yes", "y", "active")
    faults = dto.faults(body, fields)
    if faults:
        raise bad_request(faults[0])

    with engine.connect() as conn:
        if resource == "diagnoses":
            existing = repo.tenant_code_id(conn, user.tenant_id, _code(body["code"]))
        else:
            existing = _by_name(conn, _tables(resource)[1], body["name"], user.tenant_id)
    if resource == "diagnoses":
        if existing:
            update_diagnosis(engine, request, user, str(existing), body)
            return "updatedCount"
        create_diagnosis(engine, request, user, body)
    else:
        if existing:
            update_named(engine, request, user, resource, str(existing), body)
            return "updatedCount"
        create_named(engine, request, user, resource, body)
    return "createdCount"


def import_masters(engine: Engine, request: Request, user, resource: str, filename: str,
                   data: bytes) -> dict:
    if resource not in RESOURCES:
        raise bad_request("Unsupported medical master import resource.")
    required = ("code", "description") if resource == "diagnoses" else ("name",)
    result = {"createdCount": 0, "updatedCount": 0, "successCount": 0, "failureCount": 0,
              "rowErrors": []}
    for index, row in enumerate(tabular.parse_rows(filename, data, required)):
        try:
            result[_import_row(engine, request, user, resource, row)] += 1
            result["successCount"] += 1
        except Exception as error:  # one bad row must not stop the file
            if not isinstance(error, ApiError):
                logger.error("Medical master import row failed", exc_info=error)
            result["failureCount"] += 1
            result["rowErrors"].append({
                "row": index + 2,
                "message": row_error_message(error),
            })
    return result
