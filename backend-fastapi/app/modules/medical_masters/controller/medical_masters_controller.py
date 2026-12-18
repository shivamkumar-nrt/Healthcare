"""Medical masters controller (medical-masters.controller.ts): HTTP routes only."""

import math

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import dto
from app.common.guards.auth import User, is_uuid
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.core.tabular import read_upload
from app.common.pipes.validation import read_json
from app.modules.medical_masters.service import medical_masters_service as service
from app.modules.medical_masters.dto.medical_masters_dto import (DEFAULT_ICD_FIELDS, DIAGNOSIS_FIELDS, LOOKUP_QUERY,
                                             NAMED_FIELDS)
from app.modules.medical_masters.entity.medical_masters_entity import FEATURES, PERMISSION_PREFIX

_P = PERMISSION_PREFIX
_EMR = ("tenant:opd.consultation:emr", "tenant:opd.consultation:view")
_CATALOG = ("tenant:procedure.catalog:read",)

ANY_IMPORT = require_permission(*(f"{_P}{f}:import" for f in dict.fromkeys(FEATURES.values())))

# resource -> (list also allowed with, label in messages)
NAMED_ACCESS = {
    "chief-complaints": (_EMR, "Chief complaint"),
    "symptoms": (_EMR, "Symptom"),
    "symptom-locations": (_EMR, "Symptom location"),
    "symptom-durations": (_EMR, "Symptom duration"),
    "allergies": (_EMR, "Allergy"),
    "pre-op-checklists": (_CATALOG, "Pre-op checklist"),
    "post-op-instructions": (_CATALOG, "Post-op instruction"),
}

router = APIRouter(prefix="/api/v1/medical-masters", tags=["tenant-medical-masters"])


def _id(value: str) -> str:
    """NestJS validates a route's body before its id, so call this after the body."""
    if not is_uuid(value):
        raise bad_request("Id is not valid.")
    return value


def _engine(request: Request):
    return request.app.state.engine


def _assert_import(request: Request, user: User, resource: str) -> None:
    """Import ticked for one master does not import another."""
    service.assert_import(_engine(request), user, resource)


def _template_route(resource: str):
    def template(request: Request, user: User = Depends(ANY_IMPORT)):
        _assert_import(request, user, resource)
        data = service.import_template(resource, request.query_params.get("format"))
        return success(data, "Medical master import template retrieved successfully")

    router.add_api_route(f"/{resource}/import-template", template, methods=["GET"])


for _resource in FEATURES:
    _template_route(_resource)


@router.post("/{resource}/import", status_code=201)
async def import_masters(resource: str, request: Request, user: User = Depends(ANY_IMPORT)):
    await run_in_threadpool(_assert_import, request, user, resource)
    filename, content = await read_upload(request)
    data = await run_in_threadpool(
        service.import_masters, _engine(request), request, user, resource, filename, content)
    return success(data, "Medical masters imported successfully")


def _perm(feature: str, action: str, *also: str):
    return require_permission(f"{_P}{feature}:{action}", *also)


@router.get("/diagnoses")
def list_diagnoses(request: Request, user: User = Depends(_perm("diagnoses", "read"))):
    rows, meta, links = service.list_diagnoses(
        _engine(request), user.tenant_id, parse_query(request))
    return paginated(rows, meta, links, "Diagnosis masters retrieved successfully")


def _lookup_query(request: Request) -> tuple[str | None, int]:
    query = {}
    for key, value in request.query_params.multi_items():
        query.setdefault(key, []).append(value)
    query = {k: v[0] if len(v) == 1 else v for k, v in query.items()}
    if "limit" in query:
        raw = query["limit"]
        try:
            query["limit"] = float(raw) if raw.strip() else 0.0
        except (AttributeError, ValueError):
            query["limit"] = math.nan
    dto.check(query, LOOKUP_QUERY)
    return query.get("search"), int(query.get("limit", 12))


@router.get("/diagnoses/lookup")
def lookup_diagnoses(request: Request, user: User = Depends(_perm(
        "diagnoses", "read", *_EMR, *_CATALOG,
        f"{_P}prescription-templates:create", f"{_P}prescription-templates:update"))):
    search, limit = _lookup_query(request)
    data = service.lookup_diagnoses(_engine(request), user.tenant_id, search, limit)
    return success(data, "Diagnosis suggestions retrieved successfully")


@router.get("/diagnoses/default-icds")
def default_icds(request: Request, user: User = Depends(_perm("diagnoses", "read"))):
    data = service.default_icd_preview(_engine(request), user.tenant_id)
    return success(data, "Default ICD diagnosis preview retrieved successfully")


@router.post("/diagnoses/default-icds/import", status_code=201)
async def import_default_icds(
        request: Request, user: User = Depends(_perm("diagnoses", "import"))):
    body = dto.check(await read_json(request), DEFAULT_ICD_FIELDS)
    data = await run_in_threadpool(
        service.import_default_diagnoses, _engine(request), request, user,
        body["systemDiagnosisIds"])
    return success(data, "Default ICD diagnoses imported successfully")


@router.get("/diagnoses/{entry_id}")
def get_diagnosis(entry_id: str, request: Request,
                  user: User = Depends(_perm("diagnoses", "read"))):
    data = service.get_diagnosis(_engine(request), user.tenant_id, _id(entry_id))
    return success(data, "Diagnosis master retrieved successfully")


@router.post("/diagnoses", status_code=201)
async def create_diagnosis(request: Request, user: User = Depends(_perm("diagnoses", "create"))):
    body = dto.check(await read_json(request), DIAGNOSIS_FIELDS)
    data = await run_in_threadpool(
        service.create_diagnosis, _engine(request), request, user, body)
    return success(data, "Diagnosis master created successfully")


@router.put("/diagnoses/{entry_id}")
async def update_diagnosis(entry_id: str, request: Request,
                           user: User = Depends(_perm("diagnoses", "update"))):
    body = dto.check(await read_json(request), DIAGNOSIS_FIELDS)
    entry_id = _id(entry_id)
    data = await run_in_threadpool(
        service.update_diagnosis, _engine(request), request, user, entry_id, body)
    return success(data, "Diagnosis master updated successfully")


@router.delete("/diagnoses/{entry_id}")
def delete_diagnosis(entry_id: str, request: Request,
                     user: User = Depends(_perm("diagnoses", "delete"))):
    data = service.delete_diagnosis(_engine(request), request, user, _id(entry_id))
    return success(data, "Diagnosis master deleted successfully")


def _named_routes(resource: str, also: tuple, label: str) -> None:
    feature, path = FEATURES[resource], f"/{resource}"

    def list_entries(request: Request, user: User = Depends(_perm(feature, "read", *also))):
        rows, meta, links = service.list_named(
            _engine(request), user.tenant_id, resource, parse_query(request))
        return paginated(rows, meta, links, f"{label} masters retrieved successfully")

    def get_entry(entry_id: str, request: Request,
                  user: User = Depends(_perm(feature, "read"))):
        data = service.get_named(_engine(request), user.tenant_id, resource, _id(entry_id))
        return success(data, f"{label} master retrieved successfully")

    async def create_entry(request: Request, user: User = Depends(_perm(feature, "create"))):
        body = dto.check(await read_json(request), NAMED_FIELDS)
        data = await run_in_threadpool(
            service.create_named, _engine(request), request, user, resource, body)
        return success(data, f"{label} master created successfully")

    async def update_entry(entry_id: str, request: Request,
                           user: User = Depends(_perm(feature, "update"))):
        body = dto.check(await read_json(request), NAMED_FIELDS)
        entry_id = _id(entry_id)
        data = await run_in_threadpool(
            service.update_named, _engine(request), request, user, resource, entry_id, body)
        return success(data, f"{label} master updated successfully")

    def delete_entry(entry_id: str, request: Request,
                     user: User = Depends(_perm(feature, "delete"))):
        data = service.delete_named(_engine(request), request, user, resource, _id(entry_id))
        return success(data, f"{label} master deleted successfully")

    router.add_api_route(path, list_entries, methods=["GET"])
    router.add_api_route(path + "/{entry_id}", get_entry, methods=["GET"])
    router.add_api_route(path, create_entry, methods=["POST"], status_code=201)
    router.add_api_route(path + "/{entry_id}", update_entry, methods=["PUT"])
    router.add_api_route(path + "/{entry_id}", delete_entry, methods=["DELETE"])


for _resource, _spec in NAMED_ACCESS.items():
    _named_routes(_resource, *_spec)
