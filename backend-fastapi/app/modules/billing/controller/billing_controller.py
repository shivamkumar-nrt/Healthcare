"""Billing controller: billing.controller.ts and subscription-management.controller.ts routes.
Logic lives in the service files."""

from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool

from app.common.filters.errors import bad_request
from app.common.guards.auth import User, is_uuid
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import paginated, success
from app.common.pipes.pagination import parse_query
from app.common.pipes.validation import read_json
from app.modules.billing.dto import billing_dto as dtos
from app.modules.billing.service import billing_service as service
from app.modules.billing.service import billing_common_service as common
from app.modules.billing.service import billing_dashboard_service as dashboard
from app.modules.billing.service import billing_invoice_pdf_service as invoice_pdf
from app.modules.billing.service import billing_subscription_service as subscription

INVOICE = require_permission("tenant:finance.billing:invoice")
PAYMENT = require_permission("tenant:finance.billing:payment")
REFUND = require_permission("tenant:finance.billing:refund")
DISCOUNT = require_permission("tenant:finance.billing:discount")
ACCESS = require_permission("tenant:subscription:access")

router = APIRouter(prefix="/api/v1/billing", tags=["billing"])


def _uuid(value: str) -> str:
    """ParseUUIDPipe."""
    if not is_uuid(value):
        raise bad_request("Validation failed (uuid is expected)")
    return value.lower()


def _engine(request: Request):
    return request.app.state.engine


def _active(request: Request):
    return request.headers.get("x-active-branch-id")


def _pdf(filename: str, content: bytes, disposition: str) -> Response:
    return Response(content, media_type="application/pdf", headers={
        "Content-Disposition": f'{disposition}; filename="{filename}"'})


@router.get("/invoices/dashboard")
def get_dashboard(request: Request, user: User = Depends(INVOICE)):
    return success(dashboard.dashboard(_engine(request), user, _active(request)),
                   "Billing dashboard retrieved successfully")


@router.get("/invoices")
def list_invoices(request: Request, user: User = Depends(INVOICE)):
    rows, meta, links = service.list_invoices(
        _engine(request), user, _active(request), parse_query(request))
    return paginated(rows, meta, links, "Billing invoices retrieved successfully")


@router.get("/invoices/service-items")
def service_items(request: Request, user: User = Depends(INVOICE)):
    return success(service.service_items(_engine(request), user, _active(request)),
                   "Billing service items retrieved successfully")


@router.get("/invoices/billable-visits")
def billable_visits(request: Request, user: User = Depends(INVOICE)):
    query = {}
    for key in request.query_params:
        values = request.query_params.getlist(key)
        query[key] = values[0] if len(values) == 1 else values
    query = dtos.billable_visits(query)
    return success(service.billable_visits(_engine(request), user, _active(request),
                                           query["patientId"]),
                   "Billable visits retrieved successfully")


@router.get("/invoices/export")
def export(request: Request, user: User = Depends(INVOICE)):
    return success(service.export(_engine(request), user, _active(request), parse_query(request)),
                   "Billing invoices exported successfully")


@router.post("/invoices/export", status_code=201)
async def export_listed(request: Request, user: User = Depends(INVOICE)):
    dto = dtos.export_ids(await read_json(request))
    data = await run_in_threadpool(
        service.export_by_ids, _engine(request), user, _active(request), dto["invoiceIds"])
    return success(data, "Billing invoices exported successfully")


@router.post("/invoices", status_code=201)
async def create_invoice(request: Request, user: User = Depends(INVOICE)):
    dto = dtos.create_invoice(await read_json(request))
    data = await run_in_threadpool(
        service.create, _engine(request), user, _active(request), dto)
    return success(data, "Billing invoice created successfully")


@router.get("/invoices/{invoice_id}")
def get_invoice(invoice_id: str, request: Request, user: User = Depends(INVOICE)):
    return success(common.get(_engine(request), user.tenant_id, _uuid(invoice_id)),
                   "Billing invoice retrieved successfully")


@router.get("/invoices/{invoice_id}/pdf")
def get_pdf(invoice_id: str, request: Request, user: User = Depends(INVOICE)):
    filename, content = invoice_pdf.build(_engine(request), user.tenant_id, _uuid(invoice_id))
    chosen = request.query_params.getlist("disposition")
    return _pdf(filename, content, "attachment" if chosen == ["attachment"] else "inline")


def _change(method: str, path: str, guard, validate, function, message: str) -> None:
    """A write on one invoice; `function(engine, user, active, id, dto)`."""
    async def endpoint(invoice_id: str, request: Request, user: User = Depends(guard)):
        # NestJS reports a body's faults before a malformed id.
        dto = validate(await read_json(request)) if validate else None
        invoice_id = _uuid(invoice_id)
        data = await run_in_threadpool(
            function, _engine(request), user, _active(request), invoice_id, dto)
        return success(data, message)

    router.add_api_route(f"/invoices/{{invoice_id}}/{path}", endpoint, methods=[method],
                         status_code=201 if method == "POST" else 200)


_change("POST", "payments/manual", PAYMENT, dtos.manual_payment,
        lambda e, u, a, i, d: service.record_payments(
            e, u, a, i, [{"method": d["method"], "amount": d["amount"]}], d.get("notes")),
        "Invoice payment recorded successfully")
# The split route passes no active branch: the payment is stamped with the primary one.
_change("POST", "payments/split", PAYMENT, dtos.split_payment,
        lambda e, u, a, i, d: service.record_payments(
            e, u, None, i, d["payments"], d.get("notes")),
        "Invoice payment recorded successfully")
_change("POST", "send", INVOICE, None,
        lambda e, u, a, i, d: service.send(e, u, i),
        "Billing invoice sent to patient successfully")
_change("POST", "payments/create-order", PAYMENT, None,
        lambda e, u, a, i, d: service.create_order(e, u, i),
        "Invoice payment order created successfully")
_change("POST", "payments/verify", PAYMENT, dtos.verify_payment,
        lambda e, u, a, i, d: service.verify(e, u, a, i, d),
        "Invoice payment verified successfully")
_change("POST", "refunds", REFUND, dtos.refund,
        lambda e, u, a, i, d: service.request_refund(
            e, u, a, i, d.get("amount"), d.get("reason")),
        "Invoice refund request submitted successfully")
_change("PATCH", "refunds/process", REFUND, dtos.process_refund,
        lambda e, u, a, i, d: service.decide_refund(e, u, i, True, d.get("notes")),
        "Invoice refund processed successfully")
_change("PATCH", "refunds/reject", REFUND, dtos.reject_refund,
        lambda e, u, a, i, d: service.decide_refund(e, u, i, False, d["notes"]),
        "Invoice refund rejected successfully")
_change("POST", "waive", PAYMENT, dtos.waive,
        lambda e, u, a, i, d: service.waive(e, u, i, d["reason"]),
        "Invoice waived successfully")
_change("POST", "discount", DISCOUNT, dtos.discount,
        lambda e, u, a, i, d: service.discount(e, u, i, d["amount"], d["reason"]),
        "Discount applied successfully")
_change("PATCH", "cancel", INVOICE, None,
        lambda e, u, a, i, d: service.cancel(e, u, a, i),
        "Invoice cancelled successfully")


# ── The clinic's own subscription ───────────────────────────────────────────

@router.get("/subscription")
def get_management(request: Request, user: User = Depends(ACCESS)):
    return success(subscription.management(_engine(request), user.tenant_id),
                   "Subscription management data retrieved successfully")


@router.patch("/subscription/cancel")
def cancel_subscription(request: Request, user: User = Depends(ACCESS)):
    return success(subscription.cancel(_engine(request), user.tenant_id),
                   "Subscription cancellation scheduled successfully")


def _write(method: str, path: str, validate, function, message: str) -> None:
    async def endpoint(request: Request, user: User = Depends(ACCESS)):
        body = await read_json(request) if validate else None
        dto = validate(body) if validate else None
        data = await run_in_threadpool(
            function, _engine(request), user, request.path_params, dto)
        return success(data, message)

    router.add_api_route(f"/subscription/{path}", endpoint, methods=[method],
                         status_code=201 if method == "POST" else 200)


_write("PATCH", "add-ons/{slug}", dtos.toggle_add_on,
       lambda e, u, p, d: subscription.toggle_add_on(e, u.tenant_id, p["slug"], d["enabled"]),
       "Subscription add-on updated successfully")
_write("POST", "plan-change/create-order", dtos.plan_order,
       lambda e, u, p, d: subscription.plan_order(
           e, u.tenant_id, d["planId"], int(d["durationMonths"])),
       "Subscription payment order created successfully")
_write("POST", "plan-change/verify", dtos.verify_plan,
       lambda e, u, p, d: subscription.verify_plan_change(
           e, u.tenant_id, d, int(d["durationMonths"])),
       "Subscription plan changed successfully")
_write("PATCH", "billing-profile", dtos.billing_profile,
       lambda e, u, p, d: subscription.update_profile(e, u.tenant_id, d),
       "Subscription billing profile updated successfully")
_write("POST", "payment-methods/setup-order", None,
       lambda e, u, p, d: subscription.setup_order(e, u.tenant_id),
       "Payment method setup order created successfully")
_write("POST", "payment-methods/verify", dtos.payment_method,
       lambda e, u, p, d: subscription.verify_method(e, u.tenant_id, d),
       "Payment method saved successfully")


@router.patch("/subscription/payment-methods/{method_id}/default")
def set_default(method_id: str, request: Request, user: User = Depends(ACCESS)):
    # NestJS has no ParseUUIDPipe here: a malformed id reaches the database and fails there.
    return success(subscription.set_default(_engine(request), user.tenant_id, method_id),
                   "Default payment method updated successfully")


@router.post("/subscription/payment-methods/{method_id}/replace", status_code=201)
async def replace_method(method_id: str, request: Request, user: User = Depends(ACCESS)):
    dto = dtos.payment_method(await read_json(request))
    data = await run_in_threadpool(subscription.replace_method, _engine(request), user,
                                   _uuid(method_id), dto)
    return success(data, "Payment method replaced successfully")


@router.delete("/subscription/payment-methods/{method_id}")
def remove_method(method_id: str, request: Request, user: User = Depends(ACCESS)):
    return success(subscription.remove_method(_engine(request), user.tenant_id, method_id),
                   "Payment method removed successfully")


@router.get("/subscription/invoices/{invoice_id}/pdf")
def subscription_pdf(invoice_id: str, request: Request, user: User = Depends(ACCESS)):
    filename, content = subscription.invoice_pdf(_engine(request), user.tenant_id, invoice_id)
    return _pdf(filename, content, "attachment")
