"""TenantPharmacyController: the file importers (§13). HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.pharmacy_core2 import PREFIX, allow
from app.core.pharmacy_http import ok
from app.core.pharmacy_importers import read_upload_fields

from app.modules.pharmacy_imports.service import pharmacy_imports_service as service

router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])
PURCHASE = allow("inventory:purchase")
PAYMENT = allow("billing:payment")


@router.post("/suppliers/import", status_code=201)
async def import_suppliers(request: Request, user: User = Depends(PURCHASE)):
    name, data, _ = await read_upload_fields(request)
    result = await run_in_threadpool(
        service.import_suppliers, request.app.state.engine, name, data, user.tenant_id)
    return ok(result, "Supplier import completed")


@router.post("/goods-receipts/import", status_code=201)
async def import_goods_receipts(request: Request, user: User = Depends(PURCHASE)):
    name, data, fields = await read_upload_fields(request)
    result = await run_in_threadpool(
        service.import_supplier_invoice, request.app.state.engine, request, name, data, user,
        {key: fields.get(key) for key in ("supplierId", "warehouseId", "pharmacyId")})
    receipts = result["receipts"]
    return ok(result, f"Goods receipt {receipts[0]} created" if len(receipts) == 1
              else f"{len(receipts)} goods receipt(s) created")


@router.post("/supplier-bills/import", status_code=201)
async def import_supplier_bills(request: Request, user: User = Depends(PURCHASE)):
    name, data, _ = await read_upload_fields(request)
    result = await run_in_threadpool(
        service.import_opening_bills, request.app.state.engine, request, name, data, user)
    return ok(result, "Supplier bill import completed")


@router.post("/patients/credit-balances/import", status_code=201)
async def import_credit_balances(request: Request, user: User = Depends(PAYMENT)):
    name, data, _ = await read_upload_fields(request)
    result = await run_in_threadpool(
        service.import_credit_balances, request.app.state.engine, name, data, user)
    return ok(result, "Credit balance import completed")
