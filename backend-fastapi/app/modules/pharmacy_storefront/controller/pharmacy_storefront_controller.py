"""/pharmacy/storefront for staff and /patient-portal/pharmacy for the signed-in patient: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import dto
from app.common.guards.auth import User, authenticate
from app.common.filters.errors import bad_request, forbidden
from app.common.guards.permission_guard import require_permission
from app.core.nest_rules import parse_uuid_pipe
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.guards.route_throttle import throttled
from app.common.guards.throttle import enforce_throttle
from app.common.pipes.validation import read_json
from app.modules.pharmacy_storefront.service import pharmacy_storefront_service as service
from app.modules.pharmacy_storefront.dto.pharmacy_storefront_dto import LISTING, SETTINGS, numbers, order_fields

_STOCK = "tenant:pharmacy.inventory:stock"
_ISSUE = "tenant:pharmacy.dispensing:issue"
_READ = require_permission(_STOCK, _ISSUE)
_WRITE = require_permission(_STOCK)


async def _order_body(request: Request) -> dict:
    body = await read_json(request)
    if isinstance(body, dict) and isinstance(body.get("items"), list):
        body = {**body, "items": [numbers(item, "qty") for item in body["items"]]}
    return dto.check(body, order_fields(body))


def _tenant(user: User) -> str:
    if not user.tenant_id:
        raise bad_request("Authenticated user does not belong to a tenant.")
    return user.tenant_id


def _patient(limit=None):
    """JwtAuthGuard + PatientAuthGuard, behind the route's own or the global throttle."""
    limiter = throttled(*limit) if limit else enforce_throttle

    def dependency(request: Request) -> User:
        limiter(request)
        user = authenticate(request)
        if user.type != "PATIENT":
            raise forbidden("Patient access required")
        return user

    return dependency


router = APIRouter(prefix="/api/v1", tags=["pharmacy-storefront"])
_STAFF = "/pharmacy/storefront"
_PORTAL = "/patient-portal/pharmacy"


@router.get(_STAFF + "/settings")
def get_settings(request: Request, user: User = Depends(_READ)):
    data = service.get_settings(request.app.state.engine, _tenant(user))
    return success(data, "Storefront settings retrieved successfully")


@router.put(_STAFF + "/settings")
async def update_settings(request: Request, user: User = Depends(_WRITE)):
    body = numbers(await read_json(request), "deliveryCharge", "freeDeliveryAbove",
                    "minOrderValue", "holdHours")
    body = dto.check(body, SETTINGS)
    _tenant(user)
    data = await run_in_threadpool(service.update_settings, request, user, body)
    return success(data, "Storefront settings saved")


@router.get(_STAFF + "/catalogue")
def list_catalogue(request: Request, user: User = Depends(_READ)):
    rows, meta, links = service.staff_catalogue(
        request.app.state.engine, _tenant(user), parse_query(request))
    return paginated(rows, meta, links, "Storefront catalogue retrieved successfully")


@router.patch(_STAFF + "/catalogue")
async def update_listing(request: Request, user: User = Depends(_WRITE)):
    body = dto.check(await read_json(request), LISTING)
    _tenant(user)
    data = await run_in_threadpool(
        service.update_listing, request, user, body["medicineIds"], body["listed"])
    return success(data, "Storefront listing updated")


@router.get(_STAFF + "/orders")
def list_orders(request: Request, user: User = Depends(_READ)):
    rows, meta, links = service.staff_orders(
        request.app.state.engine, _tenant(user), parse_query(request))
    return paginated(rows, meta, links, "Online orders retrieved successfully")


@router.get(_STAFF + "/orders/summary")
def order_summary(request: Request, user: User = Depends(_READ)):
    data = service.order_summary(request.app.state.engine, _tenant(user))
    return success(data, "Online order summary retrieved successfully")


@router.get(_PORTAL)
def get_storefront(request: Request, user: User = Depends(_patient())):
    engine = request.app.state.engine
    data = service.storefront(engine, service.scope(engine, request, user))
    return success(data, "Storefront retrieved successfully")


@router.get(_PORTAL + "/catalogue")
def patient_catalogue(request: Request, user: User = Depends(_patient((60, 60)))):
    engine = request.app.state.engine
    rows, meta, links = service.patient_catalogue(
        engine, service.scope(engine, request, user), parse_query(request))
    return paginated(rows, meta, links, "Catalogue retrieved successfully")


@router.post(_PORTAL + "/orders", status_code=201)
async def place_order(request: Request, user: User = Depends(_patient((10, 900)))):
    body = await _order_body(request)

    def place():
        patient = service.scope(request.app.state.engine, request, user)
        return service.place_order(request, patient, body)

    return success(await run_in_threadpool(place), "Order placed")


@router.get(_PORTAL + "/orders")
def list_my_orders(request: Request, user: User = Depends(_patient())):
    engine = request.app.state.engine
    rows, meta, links = service.my_orders(
        engine, service.scope(engine, request, user), parse_query(request))
    return paginated(rows, meta, links, "Orders retrieved successfully")


@router.post(_PORTAL + "/orders/{order_id}/cancel", status_code=201)
def cancel_order(order_id: str, request: Request,
                 user: User = Depends(_patient((10, 900)))):
    parse_uuid_pipe(order_id)
    patient = service.scope(request.app.state.engine, request, user)
    data = service.cancel_my_order(request, patient, order_id)
    return success(data, "Order cancelled")
