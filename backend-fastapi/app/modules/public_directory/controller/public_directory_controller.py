"""/api/v1/directory: unauthenticated, cross-tenant. Reads no request tenant at all; the global
100 a minute is tightened to 60 a minute per route. Nothing is cached."""

from fastapi import APIRouter, Depends, Request

from app.common.filters.errors import bad_request
from app.core.nest_rules import parse_uuid_pipe, query_object
from app.core.public_branch import js_trim
from app.common.interceptors.response import paginated, success
from app.common.guards.route_throttle import throttled
from app.modules.public_directory.service import public_directory_service as service
from app.modules.public_directory.dto.public_directory_dto import DOCTORS, HOSPITALS, SLUG, validate_query

router = APIRouter(prefix="/api/v1/directory", tags=["public-directory"],
                   dependencies=[Depends(throttled(60, 60))])


def _query(request: Request, fields: dict) -> dict:
    return validate_query(query_object(request), fields)


def _read(request: Request, build):
    with request.app.state.engine.connect() as conn:
        return build(conn)


@router.get("/filters")
def filters(request: Request):
    return success(_read(request, service.get_filters), "Directory filters retrieved")


@router.get("/hospitals")
def hospitals(request: Request):
    query = _query(request, HOSPITALS)
    result = _read(request, lambda conn: service.list_hospitals(conn, query))
    return paginated(result["data"], result["meta"], result["links"],
                     "Directory hospitals retrieved")


@router.get("/hospitals/{slug}")
def hospital(slug: str, request: Request):
    cleaned = js_trim(slug).lower()
    if not SLUG.fullmatch(cleaned):
        raise bad_request("Invalid hospital")
    return success(_read(request, lambda conn: service.get_hospital(conn, cleaned)),
                   "Directory hospital retrieved")


@router.get("/doctors")
def doctors(request: Request):
    query = _query(request, DOCTORS)
    result = _read(request, lambda conn: service.list_doctors(conn, query))
    return paginated(result["data"], result["meta"], result["links"],
                     "Directory doctors retrieved")


@router.get("/doctors/{doctor_id}")
def doctor(doctor_id: str, request: Request):
    parse_uuid_pipe(doctor_id)
    return success(_read(request, lambda conn: service.get_doctor(conn, doctor_id)),
                   "Directory doctor retrieved")
