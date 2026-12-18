"""Procedure catalogue. Port of procedure-catalog.service.ts and its mapper."""

import base64
import math
import uuid
from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.core import service_catalogue as catalogue
from app.core.activity import log_activity
from app.common.guards.auth import User
from app.common.filters.errors import bad_request, not_found
from app.common.interceptors.response import iso_utc
from app.modules.procedure_catalog.repository import procedure_catalog_repository as repo
from app.modules.procedure_catalog.entity.procedure_catalog_entity import STORED, SYSTEM_DELETE_MESSAGE, SYSTEM_KEY, num


def round2(value: float) -> float:
    """Math.round((value + EPSILON) * 100) / 100."""
    return math.floor((value + 2.220446049250313e-16) * 100 + 0.5) / 100


def gst(row) -> tuple[float, float]:
    """(tax amount, total) — port of calculateServiceGst."""
    price = max(0.0, float(row["baseCost"] or 0))
    rate = 0.0 if row["taxTreatment"] == "exempt" else max(0.0, float(row["gstPercent"] or 0))
    if rate == 0:
        return 0.0, round2(price)
    taxable = price / (1 + rate / 100) if row["priceIncludesGst"] else price
    half = round2(taxable * rate / 100 / 2)
    return round2(half * 2), round2(round2(taxable) + half * 2)


def _list_item(row) -> dict:
    tax, total = gst(row)
    return {
        **catalogue.read(row),
        "id": str(row["id"]),
        "code": row["code"],
        "name": row["name"],
        "category": row["category"],
        "systemKey": row["systemKey"],
        "departmentId": str(row["departmentId"]) if row["departmentId"] else None,
        "departmentName": row["departmentName"] or "",
        "description": row["description"],
        "estimatedDurationMinutes": row["estimatedDurationMinutes"],
        "baseCost": num(row["baseCost"]),
        "gstPercent": num(row["gstPercent"]),
        "taxRateId": str(row["taxRateId"]) if row["taxRateId"] else None,
        "gstAmount": num(tax),
        "totalCost": num(total),
        "anesthesiaRequired": row["anesthesiaRequired"],
        "anesthesiaType": row["anesthesiaType"],
        "consentRequired": row["consentRequired"],
        "isActive": row["isActive"],
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def _trimmed(value) -> str | None:
    return (value or "").strip() or None


def _whole(value) -> int | None:
    return None if value is None or value == "" else math.trunc(float(value))


def _detail(row) -> dict:
    equipment = [
        {"equipmentId": i.get("equipmentId"), "label": i.get("label"),
         "quantity": num(i.get("quantity")), "notes": _trimmed(i.get("notes"))}
        for i in row["equipmentRequired"]
    ]
    materials = [
        {"consumableId": i.get("consumableId"), "name": i.get("name"),
         "category": i.get("category"), "quantity": num(i.get("quantity")), "unit": i.get("unit"),
         "unitCost": num(i.get("unitCost")), "notes": _trimmed(i.get("notes"))}
        for i in row["materialsRequired"]
    ]
    sessions = [
        {"id": s.get("id"), "order": order, "name": s.get("name"),
         "description": _trimmed(s.get("description")),
         "estimatedDurationMinutes": s.get("estimatedDurationMinutes"),
         "recommendedGapDays": s.get("recommendedGapDays"), "status": s.get("status")}
        for order, s in enumerate(row["sessions"] or [], 1)
    ]
    active = next((s for s in sessions if s["status"] == "In Progress"), None)
    return {
        **_list_item(row),
        "equipmentRequired": equipment,
        "materialsRequired": materials,
        "preOpChecklist": list(row["preOpChecklist"]),
        "postOpInstructions": list(row["postOpInstructions"]),
        "sessions": sessions,
        "equipmentCount": len(equipment),
        "materialsCount": len(materials),
        "estimatedMaterialsCost": num(sum(m["quantity"] * m["unitCost"] for m in materials)),
        "preOpChecklistCount": len(row["preOpChecklist"]),
        "postOpInstructionsCount": len(row["postOpInstructions"]),
        "sessionCount": len(sessions),
        "completedSessionCount": sum(s["status"] == "Completed" for s in sessions),
        "activeSessionOrder": active["order"] if active else None,
    }


def _find(conn: Connection, tenant_id: str, procedure_id: str):
    row = repo.find(conn, tenant_id, procedure_id)
    if not row:
        raise not_found("Procedure not found")
    return row


def _ensure_defaults(conn: Connection, tenant_id: str) -> None:
    """Every clinic has its default consultation row."""
    repo.ensure_defaults(conn, tenant_id, SYSTEM_KEY, "Aesthetic Consultation")


def list_procedures(engine: Engine, tenant_id: str, query: dict, branch_id: str | None):
    with engine.begin() as conn:
        _ensure_defaults(conn, tenant_id)
        rows, meta, links = repo.paginate_list(conn, tenant_id, query, branch_id)
    return [_list_item(row) for row in rows], meta, links


def get_summary(engine: Engine, tenant_id: str) -> dict:
    with engine.connect() as conn:
        rows = repo.summary_rows(conn, tenant_id)
    total = len(rows)
    return {
        "totalProcedures": total,
        "activeProcedures": sum(bool(r["isActive"]) for r in rows),
        "minorProcedures": sum(r["category"] == "Minor" for r in rows),
        "averageDurationMinutes": (
            math.floor(sum(r["minutes"] for r in rows) / total + 0.5) if total else 0
        ),
    }


def get_procedure(engine: Engine, tenant_id: str, procedure_id: str) -> dict:
    with engine.connect() as conn:
        return _detail(_find(conn, tenant_id, procedure_id))


def _suggestions(engine: Engine, tenant_id: str, table: str, columns: str, query: dict) -> list:
    search = (query.get("search") or "").strip().lower()
    if not search:
        return []
    limit = query.get("limit")
    with engine.connect() as conn:
        return repo.suggestions(conn, tenant_id, table, columns, search, limit)


def material_suggestions(engine: Engine, tenant_id: str, query: dict) -> list:
    rows = _suggestions(
        engine, tenant_id, "procedure_consumables",
        'id, name, category, unit, "issuePrice", "purchasePrice"', query,
    )
    return [
        {"consumableId": str(r["id"]), "name": r["name"], "category": r["category"],
         "unit": r["unit"],
         "unitCost": num(r["issuePrice"] if r["issuePrice"] is not None else r["purchasePrice"])}
        for r in rows
    ]


def equipment_suggestions(engine: Engine, tenant_id: str, query: dict) -> list:
    rows = _suggestions(engine, tenant_id, "procedure_equipment_assets", "id, name", query)
    return [{"equipmentId": str(r["id"]), "label": r["name"]} for r in rows]


def _csv(value) -> str:
    value = "" if value is None else str(value)
    if any(c in value for c in ',"\n'):
        return '"' + value.replace('"', '""') + '"'
    return value


def export_procedures(engine: Engine, tenant_id: str, params) -> dict:
    """NestJS hands the raw query string to the paginator here, so only `search`,
    `page` and `limit` take effect: column filters and sorting are ignored."""
    def whole(name, default):
        try:
            return int(float(params.get(name, default)))
        except (ValueError, OverflowError):
            return default

    query = {"page": whole("page", 1), "limit": min(whole("limit", 1000), 1000), "sortBy": None,
             "searchBy": None, "search": params.get("search") or None, "filter": None,
             "path": ""}
    with engine.connect() as conn:
        rows, _, _ = repo.paginate_export(conn, tenant_id, query)
    lines = ["Code,Name,Category,Department,Duration (Minutes),Base Cost,GST (%),GST Amount,"
             "Total Cost,Anesthesia Required,Anesthesia Type,Consent Required,Status"]
    for row in rows:
        tax, total = gst(row)
        values = (
            row["code"], row["name"], row["category"], row["departmentName"] or "",
            row["estimatedDurationMinutes"], num(row["baseCost"]), num(row["gstPercent"]),
            num(tax), num(total), "Yes" if row["anesthesiaRequired"] else "No",
            row["anesthesiaType"], "Yes" if row["consentRequired"] else "No",
            "Active" if row["isActive"] else "Inactive",
        )
        lines.append(",".join(_csv(v) for v in values))
    return {
        "fileName": f"procedure-catalog-{datetime.now(UTC):%Y-%m-%d}.csv",
        "contentType": "text/csv",
        "base64": base64.b64encode("\n".join(lines).encode()).decode(),
    }


def _sessions(items) -> list[dict]:
    """Plan order, unnamed rows dropped, each with a stable id."""
    sessions = [
        {
            "id": (item.get("id") or "").strip() or str(uuid.uuid4()),
            "name": item["name"].strip(),
            "description": _trimmed(item.get("description")),
            "estimatedDurationMinutes": _whole(item.get("estimatedDurationMinutes")),
            "recommendedGapDays": _whole(item.get("recommendedGapDays")),
            "status": item["status"],
        }
        for item in items or []
    ]
    return [s for s in sessions if s["name"]]


def _normalize(dto: dict) -> dict:
    """An update sends the whole procedure, so nothing is merged with the stored row."""
    equipment = [
        {"equipmentId": i.get("equipmentId"), "label": i["label"].strip(),
         "quantity": num(i["quantity"]), "notes": _trimmed(i.get("notes"))}
        for i in dto["equipmentRequired"]
    ]
    materials = [
        {"consumableId": i.get("consumableId"), "name": i["name"].strip(),
         "category": i["category"], "quantity": num(i["quantity"]), "unit": i["unit"],
         "unitCost": num(i["unitCost"]), "notes": _trimmed(i.get("notes"))}
        for i in dto["materialsRequired"]
    ]
    active = dto.get("isActive")
    return {
        "code": dto["code"].strip().upper(),
        "name": dto["name"].strip(),
        "category": dto["category"],
        "departmentId": dto.get("departmentId") or None,
        "description": _trimmed(dto.get("description")),
        "estimatedDurationMinutes": int(dto["estimatedDurationMinutes"]),
        "baseCost": catalogue.money(dto["baseCost"]),
        "gstPercent": catalogue.money(dto.get("gstPercent")),
        "anesthesiaRequired": dto["anesthesiaRequired"],
        "anesthesiaType": dto["anesthesiaType"] if dto["anesthesiaRequired"] else "None",
        "consentRequired": dto["consentRequired"],
        "isActive": True if active is None else active,
        **catalogue.normalize(dto),
        "equipmentRequired": [i for i in equipment if i["label"]],
        "materialsRequired": [i for i in materials if i["name"]],
        "preOpChecklist": [v.strip() for v in dto["preOpChecklist"] if v.strip()],
        "postOpInstructions": [v.strip() for v in dto["postOpInstructions"] if v.strip()],
        "sessions": _sessions(dto.get("sessions")),
    }


def _assert_payload(conn: Connection, tenant_id: str, values: dict, system_key,
                    exclude=None) -> None:
    """Every id in the payload came from the client, so each must be this clinic's."""
    if not values["departmentId"]:
        if not system_key:
            raise bad_request("Pick the department that performs this procedure.")
    elif not repo.department_exists(conn, tenant_id, values["departmentId"]):
        raise bad_request("Selected department does not belong to the authenticated tenant.")

    equipment, materials = values["equipmentRequired"], values["materialsRequired"]
    if any(i["label"] and not i["equipmentId"] for i in equipment):
        raise bad_request("Select available equipment from search results.")
    if any(i["name"] and not i["consumableId"] for i in materials):
        raise bad_request("Select available consumables from search results.")
    for table, ids, message in (
        ("procedure_equipment_assets", {i["equipmentId"] for i in equipment if i["equipmentId"]},
         "Selected equipment is not available for this tenant."),
        ("procedure_consumables", {i["consumableId"] for i in materials if i["consumableId"]},
         "Selected consumables are not available for this tenant."),
    ):
        if ids and repo.count_owned(conn, tenant_id, table, list(ids)) != len(ids):
            raise bad_request(message)

    catalogue.assert_scope(conn, tenant_id, values)
    for column, value, what in (
        ("UPPER(code)", values["code"].upper(), "code"),
        ("LOWER(name)", values["name"].lower(), "name"),
    ):
        if repo.duplicate_exists(conn, tenant_id, column, value, exclude):
            raise bad_request(f"Procedure {what} already exists.")


def _stored(row) -> dict:
    """The row in the form it is written back, so an unchanged row is left alone."""
    values = {key: row[key] for key in STORED} | catalogue.read(row)
    for key in ("baseCost", "gstPercent"):
        values[key] = catalogue.money(row[key])
    for key in ("taxRateId", "departmentId"):
        values[key] = str(row[key]) if row[key] else None
    return values


def _write(conn: Connection, tenant_id: str, procedure_id: str, before: dict,
           values: dict) -> None:
    if values == before:
        return
    repo.update(conn, tenant_id, procedure_id, values)


def _log(conn, request, user, action, procedure_id, old, new) -> None:
    log_activity(conn, request, user, action, "procedure_catalog", procedure_id, old, new)


def create_procedure(request: Request, user: User, dto: dict) -> dict:
    values = _normalize(dto)
    with request.app.state.engine.begin() as conn:
        _assert_payload(conn, user.tenant_id, values, None)
        values["taxRateId"] = None
        catalogue.apply_master_tax(conn, user.tenant_id, values, dto)
        values["tenantId"] = user.tenant_id
        procedure_id = repo.insert(conn, values)
        result = _detail(_find(conn, user.tenant_id, procedure_id))
        _log(conn, request, user, "CREATE", procedure_id, None, result)
    return result


def _change(request: Request, user: User, procedure_id: str, action: str, apply) -> dict:
    """Runs `apply(conn, row, values)` and journals the row before and after."""
    with request.app.state.engine.begin() as conn:
        row = _find(conn, user.tenant_id, procedure_id)
        old, before = _detail(row), _stored(row)
        values = dict(before)
        apply(conn, row, values)
        _write(conn, user.tenant_id, procedure_id, before, values)
        result = _detail(_find(conn, user.tenant_id, procedure_id))
        _log(conn, request, user, action, procedure_id, old, result)
    return result


def update_procedure(request: Request, user: User, procedure_id: str, dto: dict) -> dict:
    def apply(conn, row, values):
        normalized = _normalize(dto)
        _assert_payload(conn, user.tenant_id, normalized, row["systemKey"], procedure_id)
        values.update(normalized)
        catalogue.apply_master_tax(conn, user.tenant_id, values, dto)
        # Copied from NestJS: the loaded department relation wins over `departmentId`.
        if row["departmentName"] is not None:
            values["departmentId"] = str(row["departmentId"])

    return _change(request, user, procedure_id, "UPDATE", apply)


def update_status(request: Request, user: User, procedure_id: str, active: bool) -> dict:
    return _change(request, user, procedure_id, "STATUS_CHANGE",
                   lambda conn, row, values: values.update(isActive=active))


def update_sessions(request: Request, user: User, procedure_id: str, items: list) -> dict:
    return _change(request, user, procedure_id, "UPDATE",
                   lambda conn, row, values: values.update(sessions=_sessions(items)))


def delete_procedure(request: Request, user: User, procedure_id: str) -> dict:
    """Soft delete; the default consultation can only be switched off."""
    with request.app.state.engine.begin() as conn:
        row = _find(conn, user.tenant_id, procedure_id)
        if row["systemKey"]:
            raise bad_request(SYSTEM_DELETE_MESSAGE)
        old = _detail(row)
        repo.soft_delete(conn, user.tenant_id, procedure_id)
        _log(conn, request, user, "DELETE", procedure_id, old, None)
    return old
