"""Prescription templates. Port of prescription-templates.service.ts."""

import json

from fastapi import Request
from sqlalchemy.engine import Connection
from sqlalchemy.exc import IntegrityError

from app.core.activity import log_activity
from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request, not_found
from app.common.interceptors.response import iso_utc
from app.modules.appointments.repository import appointments_prescription_templates_repository as repo
from app.modules.appointments.entity.appointments_prescription_templates_entity import (
    ITEM_FIELDS, MAX_TEMPLATES_PER_DOCTOR, SCOPED)
from app.modules.appointments.service.appointments_doctors_service import list_doctors

def _response(row) -> dict:
    full_name = " ".join(filter(None, (row["firstName"], row["lastName"]))).strip()
    return {
        "id": str(row["id"]),
        "name": row["name"],
        "doctorId": str(row["doctorId"]) if row["doctorId"] else None,
        "doctorName": (full_name or row["email"]) if row["doctorId"] else None,
        "isActive": row["isActive"],
        "diagnoses": row["diagnoses"] or [],
        "items": row["items"] or [],
        "generalInstructions": row["generalInstructions"],
        "lastUsedAt": iso_utc(row["lastUsedAt"]),
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def _get(conn: Connection, tenant_id: str, template_id: str) -> dict:
    row = repo.template_row(conn, tenant_id, template_id)
    if not row:
        raise not_found("Prescription template not found")
    return _response(row)


def _appointment_doctor(conn: Connection, tenant_id: str, appointment_id: str):
    row = repo.appointment_doctor(conn, tenant_id, appointment_id)
    if not row:
        raise not_found("Appointment not found")
    return str(row[0]) if row[0] else None


def list_for_appointment(request: Request, user: User, appointment_id: str) -> list[dict]:
    with request.app.state.engine.connect() as conn:
        doctor = _appointment_doctor(conn, user.tenant_id, appointment_id)
        rows = repo.active_visible(conn, user.tenant_id, doctor)
    return [_response(row) for row in rows]


def mark_used(request: Request, user: User, appointment_id: str, template_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        doctor = _appointment_doctor(conn, user.tenant_id, appointment_id)
        found = repo.visible_id(conn, user.tenant_id, template_id, doctor)
        if not found:
            raise not_found("Prescription template not found")
        repo.touch_used(conn, found, user.tenant_id)
    return {"id": str(found)}


def list_masters(request: Request, user: User, query: dict):
    where, params = [SCOPED], {"tenant": user.tenant_id}
    # Searched here, not by the paginator, so diagnoses (jsonb) match too.
    search = (query["search"] or "").strip()
    if search:
        where.append("(t.name ILIKE :term OR t.diagnoses::text ILIKE :term)")
        for char in ("\\", "%", "_"):
            search = search.replace(char, "\\" + char)
        params["term"] = f"%{search}%"
    with request.app.state.engine.connect() as conn:
        rows, meta, links = repo.page(conn, query | {"search": None}, where, params)
    return [_response(row) for row in rows], meta, links


def get_template(request: Request, user: User, template_id: str) -> dict:
    with request.app.state.engine.connect() as conn:
        return _get(conn, user.tenant_id, template_id)


def doctors(request: Request, user: User) -> list[dict]:
    with request.app.state.engine.connect() as conn:
        return list_doctors(conn, user)


def _clean(dto: dict) -> dict:
    name = dto["name"].strip()
    if not name:
        raise bad_request("Template name is required.")
    items = []
    for item in dto["items"]:
        cleaned = {"medication": item["medication"].strip()}
        if item.get("medicineId"):
            cleaned["medicineId"] = item["medicineId"]
        for key in ITEM_FIELDS:
            value = (item.get(key) or "").strip()
            if value:
                cleaned[key] = value
        if cleaned["medication"]:
            items.append(cleaned)
    if not items:
        raise bad_request("A template needs at least one medicine.")
    diagnoses = [{"code": d["code"].strip(), "description": d["description"].strip()}
                 for d in dto["diagnoses"]]
    active = dto.get("isActive")
    return {
        "name": name,
        "doctorId": dto.get("doctorId"),
        "isActive": True if active is None else active,
        "items": items,
        "diagnoses": [d for d in diagnoses if d["code"] or d["description"]],
        "generalInstructions": (dto.get("generalInstructions") or "").strip() or None,
    }


def _assert_doctor(conn: Connection, user: User, doctor_id: str | None) -> None:
    if doctor_id is not None and not any(d["id"] == doctor_id for d in list_doctors(conn, user)):
        raise bad_request("Choose a doctor of this clinic.")


def _taken(name: str) -> ApiError:
    return ApiError(409, f'A template named "{name}" already exists for this doctor.')


def _assert_name_free(conn: Connection, tenant_id: str, clean: dict, exclude: str | None = None):
    clash = repo.name_clash(conn, tenant_id, clean, exclude)
    if clash:
        raise _taken(clash[0])


def _bind(clean: dict) -> dict:
    return clean | {"items": json.dumps(clean["items"]),
                    "diagnoses": json.dumps(clean["diagnoses"])}


def _log(conn: Connection, request: Request, user: User, action: str, template_id: str,
         template: dict) -> None:
    """Name, counts and doctor only: the medicines are clinical content."""
    summary = {
        "name": template["name"],
        "itemCount": len(template["items"] or []),
        "diagnosisCount": len(template["diagnoses"] or []),
        "doctorId": str(template["doctorId"]) if template["doctorId"] else None,
    }
    log_activity(conn, request, user, action, "prescription_template", template_id, None,
                 None if action == "DELETE" else summary)


def create_template(request: Request, user: User, dto: dict) -> dict:
    clean = _clean(dto)
    engine = request.app.state.engine
    with engine.connect() as conn:
        _assert_doctor(conn, user, clean["doctorId"])
        _assert_name_free(conn, user.tenant_id, clean)
        count = repo.count_for_doctor(conn, user.tenant_id, clean["doctorId"])
    if count >= MAX_TEMPLATES_PER_DOCTOR:
        raise bad_request(f"A doctor can have up to {MAX_TEMPLATES_PER_DOCTOR} templates."
                          " Delete one to add another.")
    try:
        with engine.begin() as conn:
            template_id = repo.insert_template(conn, _bind(clean) | {"tenant": user.tenant_id})
            _log(conn, request, user, "CREATE", template_id, clean)
    except IntegrityError as error:
        if getattr(error.orig, "pgcode", None) == "23505":
            raise _taken(clean["name"]) from None
        raise
    with engine.connect() as conn:
        return _get(conn, user.tenant_id, template_id)


def _find(conn: Connection, tenant_id: str, template_id: str):
    row = repo.template_basic(conn, tenant_id, template_id)
    if not row:
        raise not_found("Prescription template not found")
    return row


def update_template(request: Request, user: User, template_id: str, dto: dict) -> dict:
    engine = request.app.state.engine
    with engine.connect() as conn:
        template = _find(conn, user.tenant_id, template_id)
        template_id = str(template["id"])
        clean = _clean(dto)
        current = str(template["doctorId"]) if template["doctorId"] else None
        if clean["doctorId"] != current:
            _assert_doctor(conn, user, clean["doctorId"])
        _assert_name_free(conn, user.tenant_id, clean, template_id)
    try:
        with engine.begin() as conn:
            # updatedAt moves only when a value changes, as TypeORM's save does.
            repo.update_template(conn, _bind(clean) | {"id": template_id, "tenant": user.tenant_id})
            _log(conn, request, user, "UPDATE", template_id, clean)
    except IntegrityError as error:
        if getattr(error.orig, "pgcode", None) == "23505":
            raise _taken(clean["name"]) from None
        raise
    with engine.connect() as conn:
        return _get(conn, user.tenant_id, template_id)


def delete_template(request: Request, user: User, template_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        template = dict(_find(conn, user.tenant_id, template_id))
        template_id = str(template["id"])
        repo.soft_delete(conn, template_id, user.tenant_id)
        _log(conn, request, user, "DELETE", template_id, template)
    return {"id": template_id}
