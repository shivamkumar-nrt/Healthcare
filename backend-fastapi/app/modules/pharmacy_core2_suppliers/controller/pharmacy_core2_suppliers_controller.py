"""/pharmacy/suppliers* (CRUD, options, export), outside-doctors and prescribers."""

from fastapi import APIRouter, Depends, Request

from app.core import dto
from app.common.guards.auth import User
from app.common.pipes.pagination import parse_query
from app.core.pharmacy_common import param_id, pipe_uuid
from app.core.pharmacy_core2 import PREFIX, allow, read, write
from app.core.pharmacy_http import ok, query_dto, read_body
from app.core.pharmacy_values import convert
from app.common.interceptors.response import paginated
from app.common.pipes.validation import read_json

from app.modules.pharmacy_core2_suppliers.service import pharmacy_core2_suppliers_service as service
from app.modules.pharmacy_core2_suppliers.dto.pharmacy_core2_suppliers_dto import (
    CREATE_DOCTOR,
    DOCTOR_QUERY,
    OPTION_FIELDS,
    SUPPLIER_FIELDS,
    TRIMMED,
    UPDATE_DOCTOR,
)

router = APIRouter(prefix=PREFIX, tags=["pharmacy"])
READ = allow("inventory:stock", "inventory:purchase")
STOCK = allow("inventory:stock")
DISPENSE = allow("dispensing:issue")
OPTIONS = allow("inventory:stock", "inventory:purchase", "accounting:read")


async def _doctor_body(request, fields) -> dict:
    """@Transform trims these before they are judged."""
    body = convert(await read_json(request))
    for key in TRIMMED:
        if isinstance(body.get(key), str):
            body[key] = body[key].strip()
    return dto.check(body, fields)


@router.get("/suppliers/gstin-lookup/{gstin}")
def gstin_lookup(gstin: str, request: Request, user: User = Depends(STOCK)):
    query_dto(request, user)
    return ok(service.lookup_gstin(gstin), "GST registration found")


@router.get("/suppliers")
def suppliers(request: Request, user: User = Depends(READ)):
    query_dto(request, user)
    rows, meta, links = read(request, lambda c: service.list_suppliers(
        c, user.tenant_id, parse_query(request)))
    return paginated(rows, meta, links, "Suppliers retrieved successfully")


@router.get("/suppliers/export")
def export(request: Request, user: User = Depends(READ)):
    query_dto(request, user)
    return ok(read(request, lambda c: service.export_suppliers(
        c, user.tenant_id, parse_query(request))), "Suppliers exported successfully")


@router.get("/outside-doctors")
def outside_doctors(request: Request, user: User = Depends(DISPENSE)):
    query = query_dto(request, user)
    if "includeInactive" in query:
        query["includeInactive"] = query["includeInactive"] == "true"
    query = dto.check(query, DOCTOR_QUERY)
    return ok(read(request, lambda c: service.outside_doctors(
        c, user.tenant_id, query.get("includeInactive"), query.get("search"))),
        "Outside doctors retrieved successfully")


@router.post("/outside-doctors", status_code=201)
async def create_doctor(request: Request, user: User = Depends(DISPENSE)):
    body = await _doctor_body(request, CREATE_DOCTOR)
    return ok(write(request, lambda c: service.create_doctor(c, user.tenant_id, body)),
              "Outside doctor added successfully")


@router.patch("/outside-doctors/{id}")
async def update_doctor(id: str, request: Request, user: User = Depends(DISPENSE)):
    body = await _doctor_body(request, UPDATE_DOCTOR)
    pipe_uuid(id)
    return ok(write(request, lambda c: service.update_doctor(c, user.tenant_id, id, body)),
              "Outside doctor saved successfully")


@router.get("/prescribers/options")
def prescribers(request: Request, user: User = Depends(DISPENSE)):
    query_dto(request, user)
    return ok(read(request, lambda c: service.prescriber_options(c, user.tenant_id)),
              "Prescriber options retrieved successfully")


@router.get("/suppliers/options")
def options(request: Request, user: User = Depends(OPTIONS)):
    query = query_dto(request, user, OPTION_FIELDS)
    return ok(read(request, lambda c: service.options(
        c, user.tenant_id, query.get("includeInactive"))),
        "Supplier options retrieved successfully")


@router.get("/suppliers/{id}")
def supplier(id: str, request: Request, user: User = Depends(READ)):
    query_dto(request, user)
    param_id(id)
    return ok(read(request, lambda c: service.response(
        service.supplier_of(c, user.tenant_id, id))), "Supplier retrieved successfully")


@router.post("/suppliers", status_code=201)
async def create(request: Request, user: User = Depends(STOCK)):
    body = await read_body(request, SUPPLIER_FIELDS)
    return ok(write(request, lambda c: service.create_supplier(c, user.tenant_id, body)),
              "Supplier created successfully")


@router.put("/suppliers/{id}")
async def update(id: str, request: Request, user: User = Depends(STOCK)):
    body = await read_body(request, SUPPLIER_FIELDS)
    param_id(id)
    return ok(write(request, lambda c: service.update_supplier(c, user.tenant_id, id, body)),
              "Supplier updated successfully")


@router.delete("/suppliers/{id}")
def delete(id: str, request: Request, user: User = Depends(STOCK)):
    param_id(id)
    return ok(write(request, lambda c: service.delete_supplier(c, user.tenant_id, id)),
              "Supplier deleted successfully")
