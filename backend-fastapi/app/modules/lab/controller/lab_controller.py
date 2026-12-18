"""lab.controller.ts: HTTP routes only. Logic lives in the service files."""

from fastapi import APIRouter, Depends, Request, Response
from starlette.concurrency import run_in_threadpool

from app.core.dto import Field, check, string, uuid_value
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import paginated, success
from app.modules.ipd_beds.service.ipd_beds_common_service import body_dto, to_number
from app.modules.lab.service import lab_catalogue_service as catalogue
from app.modules.lab.service import lab_external_service as external
from app.modules.lab.service import lab_orders_service as orders
from app.modules.lab.service import lab_report_service as report
from app.modules.lab.service import lab_results_service as results
from app.modules.lab.dto.lab_dto import (
    ACKNOWLEDGE_FIELDS, LINK_FIELDS, ORDER_FIELDS, ORDER_STATUS_FIELDS, OUTSIDE_FIELDS,
    RESULT_FIELDS, SAMPLE_STATUS_FIELDS, SEND_FIELDS, SETTINGS_FIELDS, TEST_FIELDS,
    TEST_STATUS_FIELDS, VERIFY_FIELDS, _matches)

router = APIRouter(prefix="/api/v1/lab")


_ORD = "tenant:diagnostics.laboratory:orders"
_RES = "tenant:diagnostics.laboratory:results"
_DOCS = "tenant:patient.registration:documents"
_EMR = "tenant:opd.consultation:emr"
ORDERS = require_permission(_ORD)
RESULTS = require_permission(_RES)
ORDERS_OR_RESULTS = require_permission(_ORD, _RES)
OUTSIDE = require_permission(_RES, _ORD, _DOCS)
OUTSIDE_READ = require_permission(_RES, _ORD, _EMR, "tenant:opd.consultation:view")
OUTSIDE_GENERATE = require_permission(_RES, _ORD, _EMR)


async def _order_body(request: Request) -> dict:
    """An order's body with `discount` as @Type(() => Number) leaves it."""
    from app.common.pipes.validation import read_json

    body = await read_json(request)
    body = dict(body) if isinstance(body, dict) else {}
    if body.get("discount") is not None:
        body["discount"] = to_number(body["discount"])
    return check(body, ORDER_FIELDS)


async def _test_body(request: Request) -> dict:
    from app.common.pipes.validation import read_json

    body = await read_json(request)
    body = dict(body) if isinstance(body, dict) else {}
    for key in ("price", "cost", "tatHours"):
        if body.get(key) is not None:
            body[key] = to_number(body[key])
    return check(body, TEST_FIELDS)


# -- path parameters --

def _id(value: str) -> str:
    """LabIdParamDto."""
    return check({"id": value}, {"id": Field(*_matches("id", r"[A-Z]{3,5}-[\w-]+"))})["id"]


def _order_id(value: str) -> str:
    fields = {"orderId": Field(*_matches("orderId", r"LAB-[\w-]+"))}
    return check({"orderId": value}, fields)["orderId"]


def _external_test(order_id: str, test_id: str) -> None:
    check({"id": order_id, "testId": test_id},
          {"id": Field(*_matches("id", r"LAB-[\w-]+")), "testId": Field(*string("testId", 24))})


def _patient_id(value: str) -> str:
    check({"patientId": value}, {"patientId": Field(*uuid_value("patientId"))})
    return value


def _page(result, message: str) -> dict:
    return paginated(*result, message)


# -- overview --

@router.get("/dashboard")
def dashboard(request: Request, user: User = Depends(ORDERS_OR_RESULTS)):
    return success(catalogue.dashboard(request, user), "Lab dashboard retrieved successfully")


@router.get("/meta/patients")
def patients(request: Request, user: User = Depends(ORDERS)):
    return success(catalogue.patients(request, user), "Lab patients retrieved successfully")


@router.get("/meta/doctors")
def doctors(request: Request, user: User = Depends(ORDERS)):
    return success(catalogue.doctors(request, user), "Lab doctors retrieved successfully")


@router.get("/meta/categories")
def categories(request: Request, user: User = Depends(ORDERS)):
    return success(catalogue.distinct(request, user, "category"),
                   "Lab categories retrieved successfully")


@router.get("/meta/sample-types")
def sample_types(request: Request, user: User = Depends(ORDERS)):
    return success(catalogue.distinct(request, user, "sampleType"),
                   "Lab sample types retrieved successfully")


@router.get("/report-settings")
def get_settings(request: Request, user: User = Depends(ORDERS)):
    return success(catalogue.get_report_settings(request, user),
                   "Lab report settings retrieved successfully")


@router.put("/report-settings")
async def put_settings(request: Request, user: User = Depends(ORDERS)):
    dto = await body_dto(request, SETTINGS_FIELDS)
    data = await run_in_threadpool(catalogue.update_report_settings, request, user, dto)
    return success(data, "Lab report settings updated successfully")


# -- tests --

@router.get("/tests")
def list_tests(request: Request, user: User = Depends(ORDERS)):
    return _page(catalogue.list_tests(request, user), "Lab tests retrieved successfully")


@router.get("/tests/export")
def export_tests(request: Request, user: User = Depends(ORDERS)):
    return success(catalogue.export_tests(request, user), "Lab tests exported successfully")


@router.get("/tests/{test_id}")
def get_test(test_id: str, request: Request, user: User = Depends(ORDERS)):
    return success(catalogue.get_test(request, user, _id(test_id)),
                   "Lab test retrieved successfully")


@router.post("/tests", status_code=201)
async def create_test(request: Request, user: User = Depends(ORDERS)):
    dto = await _test_body(request)
    data = await run_in_threadpool(catalogue.create_test, request, user, dto)
    return success(data, "Lab test created successfully")


@router.put("/tests/{test_id}")
async def update_test(test_id: str, request: Request, user: User = Depends(ORDERS)):
    dto = await _test_body(request)
    data = await run_in_threadpool(catalogue.update_test, request, user, _id(test_id), dto)
    return success(data, "Lab test updated successfully")


@router.patch("/tests/{test_id}/status")
async def test_status(test_id: str, request: Request, user: User = Depends(ORDERS)):
    dto = await body_dto(request, TEST_STATUS_FIELDS)
    data = await run_in_threadpool(
        catalogue.set_test_status, request, user, _id(test_id), dto["isActive"])
    return success(data, "Lab test status updated successfully")


# -- orders --

@router.get("/orders")
def list_orders(request: Request, user: User = Depends(ORDERS)):
    return _page(orders.page_orders(request, user), "Lab orders retrieved successfully")


@router.get("/orders/export")
def export_orders(request: Request, user: User = Depends(ORDERS)):
    return success(orders.export_orders(request, user), "Lab orders exported successfully")


@router.get("/orders/{order_id}")
def get_order(order_id: str, request: Request, user: User = Depends(ORDERS)):
    return success(orders.get_order(request, user, _id(order_id)),
                   "Lab order retrieved successfully")


@router.post("/orders", status_code=201)
async def create_order(request: Request, user: User = Depends(ORDERS)):
    dto = await _order_body(request)
    data = await run_in_threadpool(orders.create_order, request, user, dto)
    return success(data, "Lab order created successfully")


@router.put("/orders/{order_id}")
async def update_order(order_id: str, request: Request, user: User = Depends(ORDERS)):
    dto = await _order_body(request)
    data = await run_in_threadpool(orders.update_order, request, user, _id(order_id), dto)
    return success(data, "Lab order updated successfully")


@router.post("/orders/{order_id}/acknowledge", status_code=201)
async def acknowledge(order_id: str, request: Request, user: User = Depends(ORDERS_OR_RESULTS)):
    dto = await body_dto(request, ACKNOWLEDGE_FIELDS)
    data = await run_in_threadpool(
        orders.acknowledge, request, user, _id(order_id), dto.get("note"))
    return success(data, "Lab report marked received")


@router.patch("/orders/{order_id}/status")
async def order_status(order_id: str, request: Request, user: User = Depends(ORDERS)):
    dto = await body_dto(request, ORDER_STATUS_FIELDS)
    data = await run_in_threadpool(orders.update_status, request, user, _id(order_id), dto)
    return success(data, "Lab order status updated successfully")


# -- samples --

@router.get("/samples")
def list_samples(request: Request, user: User = Depends(ORDERS)):
    return _page(orders.page_samples(request, user), "Lab samples retrieved successfully")


@router.get("/samples/export")
def export_samples(request: Request, user: User = Depends(ORDERS)):
    return success(orders.export_samples(request, user), "Lab samples exported successfully")


@router.get("/samples/{sample_id}")
def get_sample(sample_id: str, request: Request, user: User = Depends(ORDERS)):
    return success(orders.get_sample(request, user, _id(sample_id)),
                   "Lab sample retrieved successfully")


@router.patch("/samples/{sample_id}/status")
async def sample_status(sample_id: str, request: Request, user: User = Depends(ORDERS)):
    dto = await body_dto(request, SAMPLE_STATUS_FIELDS)
    data = await run_in_threadpool(orders.update_sample, request, user, _id(sample_id), dto)
    return success(data, "Lab sample status updated successfully")


# -- results --

@router.get("/results")
def list_results(request: Request, user: User = Depends(RESULTS)):
    return _page(orders.page_orders(request, user, results_only=True),
                 "Lab results retrieved successfully")


@router.get("/results/export")
def export_results(request: Request, user: User = Depends(RESULTS)):
    return success(orders.export_results(request, user), "Lab results exported successfully")


@router.get("/results/{order_id}")
def result_sheet(order_id: str, request: Request, user: User = Depends(RESULTS)):
    return success(results.get_sheet(request, user, _order_id(order_id)),
                   "Lab result sheet retrieved successfully")


@router.put("/results/{order_id}")
async def save_results(order_id: str, request: Request, user: User = Depends(RESULTS)):
    dto = await body_dto(request, RESULT_FIELDS)
    data = await run_in_threadpool(results.save, request, user, _order_id(order_id), dto)
    return success(data, "Lab results saved successfully")


@router.patch("/results/{order_id}/verify")
async def verify_results(order_id: str, request: Request, user: User = Depends(RESULTS)):
    dto = await body_dto(request, VERIFY_FIELDS)
    data = await run_in_threadpool(
        results.verify, request, user, _order_id(order_id), dto.get("testIds"))
    return success(data, "Lab results verified successfully")


@router.post("/results/{order_id}/ai-extract", status_code=201)
async def ai_extract(order_id: str, request: Request, user: User = Depends(RESULTS)):
    order_id = _order_id(order_id)
    file = await results.report_file(request)
    data = await run_in_threadpool(results.extract, request, user, order_id, file)
    return success(data, "Lab report extracted successfully")


# -- report files and outside labs --

@router.post("/orders/{order_id}/report/upload", status_code=201)
async def upload_report(order_id: str, request: Request, user: User = Depends(ORDERS)):
    order_id = _id(order_id)
    file = await results.report_file(request)
    data = await run_in_threadpool(results.upload, request, user, order_id, file)
    return success(data, "Lab report uploaded successfully")


@router.post("/orders/{order_id}/external-report", status_code=201)
async def import_external(order_id: str, request: Request, user: User = Depends(OUTSIDE)):
    order_id = _id(order_id)
    form = await external.report_form(request)
    data = await run_in_threadpool(external.import_report, request, user, order_id, form)
    return success(data, "Outside lab report imported")


@router.post("/orders/{order_id}/external-tests", status_code=201)
async def send_outside(order_id: str, request: Request, user: User = Depends(OUTSIDE)):
    dto = await body_dto(request, OUTSIDE_FIELDS)
    data = await run_in_threadpool(external.send_outside, request, user, _id(order_id), dto)
    return success(data, "Tests sent to an outside lab")


@router.post("/orders/{order_id}/external-report/link", status_code=201)
async def link_external(order_id: str, request: Request, user: User = Depends(OUTSIDE)):
    dto = await body_dto(request, LINK_FIELDS)
    data = await run_in_threadpool(external.link_report, request, user, _id(order_id), dto)
    return success(data, "Outside lab report linked")


@router.get("/orders/{order_id}/external-reports")
def order_external(order_id: str, request: Request, user: User = Depends(OUTSIDE)):
    return success(external.for_order(request, user, _id(order_id)),
                   "Outside lab reports retrieved")


@router.delete("/orders/{order_id}/external-report/{test_id}")
def revert_external(order_id: str, test_id: str, request: Request,
                    user: User = Depends(OUTSIDE)):
    _external_test(order_id, test_id)
    return success(external.revert(request, user, order_id, test_id),
                   "Test moved back to the clinic's lab")


@router.get("/patients/{patient_id}/external-reports")
def patient_external(patient_id: str, request: Request, user: User = Depends(OUTSIDE_READ)):
    return success(external.for_patient(request, user, _patient_id(patient_id)),
                   "Outside lab reports retrieved")


@router.post("/patients/{patient_id}/external-reports/{document_id}/generate", status_code=201)
def generate_external(patient_id: str, document_id: str, request: Request,
                      user: User = Depends(OUTSIDE_GENERATE)):
    check({"patientId": patient_id, "documentId": document_id},
          {"documentId": Field(*uuid_value("documentId")),
           "patientId": Field(*uuid_value("patientId"))})
    data = external.generate(request, user, patient_id, document_id)
    return success(data, "Outside lab report read")


@router.post("/orders/{order_id}/report/send", status_code=201)
async def send_report(order_id: str, request: Request, user: User = Depends(RESULTS)):
    dto = await body_dto(request, SEND_FIELDS)
    data = await run_in_threadpool(
        report.send_report, request, user, _id(order_id), dto.get("recipients"))
    return success(data, "Lab report sent successfully")


@router.get("/orders/{order_id}/report/pdf")
def report_pdf(order_id: str, request: Request, user: User = Depends(ORDERS_OR_RESULTS)):
    name, content = report.pdf(request, user, _id(order_id))
    return Response(content, media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="{name}"'})
