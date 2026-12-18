"""The routes of appointments.controller.ts (all but PDF generation and AI).

Fixed paths are declared before `/appointments/{appointment_id}`, which would swallow them.
"""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User, is_uuid
from app.core.dto import Field, check, uuid_value
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.billing.dto import billing_dto as billing_dtos
from app.modules.appointments.dto import appointments_dto as query_dto
from app.modules.appointments.dto import appointments_bill_dto as bill_dto
from app.modules.appointments.dto import appointments_write_dto as write_dto
from app.modules.appointments.service import appointments_bill_service as bill
from app.modules.appointments.service import appointments_consultation_record_service as consultation_record
from app.modules.appointments.service import appointments_doctors_service as doctors
from app.modules.appointments.service import appointments_extras_service as extras
from app.modules.appointments.service import appointments_journey_service as journey
from app.modules.appointments.service import appointments_reads_service as reads
from app.modules.appointments.service import appointments_referral_writes_service as referral_writes
from app.modules.appointments.service import appointments_referrals_service as referrals
from app.modules.appointments.service import appointments_slots_service as slots
from app.modules.appointments.service import appointments_writes_service as writes

_APPOINTMENT = "tenant:opd.appointment:"
_CONSULT = "tenant:opd.consultation:"
BOOKING = _APPOINTMENT + "booking"
EMR_KEY, VIEW_KEY = _CONSULT + "emr", _CONSULT + "view"
PAY_KEY = "tenant:finance.billing:payment"
BOOK = require_permission(BOOKING)
EMR = require_permission(EMR_KEY)
READ = require_permission(BOOKING, EMR_KEY, VIEW_KEY)
CLINICAL = require_permission(EMR_KEY, VIEW_KEY)
QUEUE = require_permission(PAY_KEY, BOOKING, EMR_KEY, VIEW_KEY)
PAY = require_permission(PAY_KEY)
REFER = require_permission(BOOKING, "tenant:nav.opd.referrals:read")
INVOICE = require_permission("tenant:finance.billing:invoice")
LAB = require_permission("tenant:diagnostics.laboratory:orders",
                         "tenant:diagnostics.laboratory:results")
PROCEDURE = require_permission("tenant:procedure.workflow:read")

router = APIRouter(tags=["tenant-appointments"])
BASE = "/appointments"
ONE = BASE + "/{appointment_id}"
JOURNEY = ONE + "/patient-journey"


def _id(value: str, key: str = "id") -> None:
    check({key: value}, {key: Field(*uuid_value(key))})


def _engine(request: Request):
    return request.app.state.engine


def _read(request: Request, function, *args):
    with _engine(request).connect() as conn:
        return function(conn, *args)


def _write(request: Request, function, *args):
    with _engine(request).begin() as conn:
        return function(conn, *args)


@router.get(BASE + "/meta/doctors")
def meta_doctors(request: Request, user: User = Depends(READ)):
    return success(_read(request, doctors.list_doctors, user),
                   "Appointment doctors retrieved successfully")


@router.get(BASE + "/meta/patients")
def meta_patients(request: Request, user: User = Depends(READ)):
    dto = query_dto.read(request, query_dto.META_PATIENTS)
    return success(_read(request, reads.meta_patients, user, dto),
                   "Appointment patients retrieved successfully")


@router.get(BASE + "/meta/availability")
def meta_availability(request: Request, user: User = Depends(READ)):
    dto = query_dto.read(request, query_dto.AVAILABILITY)
    return success(_read(request, slots.availability, user, dto),
                   "Appointment availability retrieved successfully")


def _list_args(request: Request):
    params = request.query_params
    every = params.getlist("includeAllDoctors") == ["true"]
    return parse_query(request), params.get("consultationType"), every


@router.get(BASE)
def list_appointments(request: Request, user: User = Depends(READ)):
    rows, meta, links = _read(request, reads.list_appointments, request, user,
                              *_list_args(request))
    return paginated(rows, meta, links, "Appointments retrieved successfully")


@router.get(BASE + "/export")
def export_appointments(request: Request, user: User = Depends(READ)):
    return success(_read(request, reads.export, request, user, *_list_args(request)),
                   "Appointments export generated successfully")


@router.get(BASE + "/dashboard")
def dashboard(request: Request, user: User = Depends(BOOK)):
    dto = query_dto.read(request, query_dto.DASHBOARD)
    return success(_read(request, reads.dashboard, request, user, dto),
                   "Appointment dashboard retrieved successfully")


@router.get(BASE + "/queue")
def queue(request: Request, user: User = Depends(QUEUE)):
    dto = query_dto.read(request, query_dto.QUEUE)
    return success(_read(request, reads.queue, request, user, dto),
                   "Appointment queue retrieved successfully")


@router.get(BASE + "/queue/display")
def queue_display(request: Request, user: User = Depends(QUEUE)):
    dto = query_dto.read(request, query_dto.QUEUE_DISPLAY)
    return success(_read(request, reads.queue_display, request, user, dto),
                   "Queue display retrieved successfully")


@router.get(BASE + "/referrals")
def list_referrals(request: Request, user: User = Depends(REFER)):
    dto = query_dto.read(request, query_dto.REFERRALS)
    return success(_read(request, referrals.list_referrals, user, reads.active_branch(request),
                         dto), "Appointment referrals retrieved successfully")


@router.get(BASE + "/referrals/{referral_id}")
def get_referral(referral_id: str, request: Request, user: User = Depends(REFER)):
    _id(referral_id)
    return success(_read(request, referrals.get, user, referral_id),
                   "Appointment referral retrieved successfully")


@router.get(BASE + "/follow-ups")
def follow_ups(request: Request, user: User = Depends(BOOK)):
    return success(_read(request, journey.follow_ups, user, reads.active_branch(request)),
                   "Appointment follow-ups retrieved successfully")


@router.get(BASE + "/prescriptions/board")
def board(request: Request, user: User = Depends(CLINICAL)):
    dto = query_dto.read(request, query_dto.BOARD)
    return success(_read(request, reads.board, user, dto),
                   "Appointment prescription board retrieved successfully")


@router.get(BASE + "/patients/{patient_id}/procedure-notes")
def patient_procedure_notes(patient_id: str, request: Request, user: User = Depends(PROCEDURE)):
    if not is_uuid(patient_id):
        raise bad_request("Validation failed (uuid is expected)")
    return success(_read(request, journey.procedure_notes, user, patient_id),
                   "Patient procedure notes retrieved successfully")


def _get(path: str, guard, function, message: str) -> None:
    """A read that takes only the appointment id."""

    def endpoint(appointment_id: str, request: Request, user: User = Depends(guard)):
        _id(appointment_id)
        return success(_read(request, function, user, appointment_id), message)

    router.add_api_route(path, endpoint, methods=["GET"], name=function.__name__)


_get(ONE, READ, reads.get, "Appointment retrieved successfully")
_get(ONE + "/consultation-record", CLINICAL, consultation_record.get,
     "Consultation record retrieved successfully")
_get(ONE + "/status-history", READ, reads.status_history,
     "Appointment status history retrieved successfully")
_get(ONE + "/patient-sidebar-history", READ, journey.sidebar,
     "Appointment patient sidebar history retrieved successfully")
_get(ONE + "/referrals", EMR, referrals.for_appointment,
     "Consultation referrals retrieved successfully")
_get(ONE + "/prescription", CLINICAL, reads.prescription,
     "Appointment prescription retrieved successfully")
_get(ONE + "/procedures", CLINICAL, journey.procedures,
     "Appointment procedures retrieved successfully")
_get(ONE + "/procedures/carried-forward", CLINICAL, journey.carried_forward,
     "Carried-forward procedures retrieved successfully")
_get(ONE + "/billing", PAY, reads.billing, "Appointment billing summary retrieved successfully")
_get(ONE + "/doctor-note", CLINICAL, reads.doctor_note, "Doctor note retrieved successfully")
_get(ONE + "/services", BOOK, reads.services, "Appointment services retrieved successfully")
_get(JOURNEY + "/procedure-notes", PROCEDURE, journey.appointment_procedure_notes,
     "Patient procedure notes retrieved successfully")


def _journey(name: str, guard, function, message: str, *extra) -> None:
    def endpoint(appointment_id: str, request: Request, user: User = Depends(guard)):
        _id(appointment_id)
        rows, meta, links = _read(request, function, user, appointment_id, parse_query(request),
                                  *extra)
        return paginated(rows, meta, links, message)

    router.add_api_route(f"{JOURNEY}/{name}", endpoint, methods=["GET"], name=function.__name__)


_journey("appointments", READ, journey.journey_appointments,
         "Patient journey appointments retrieved successfully")
_journey("doctors", READ, journey.journey_doctors,
         "Patient journey doctors retrieved successfully")
_journey("notes", CLINICAL, journey.journey_notes,
         "Patient journey notes retrieved successfully", True)
_journey("ai-summaries", CLINICAL, journey.journey_ai_summaries,
         "Patient journey AI summaries retrieved successfully")
_journey("invoices", INVOICE, journey.journey_invoices,
         "Patient journey invoices retrieved successfully")
_journey("lab-orders", LAB, journey.journey_lab_orders,
         "Patient journey lab orders retrieved successfully")
_journey("prescriptions", CLINICAL, journey.journey_prescriptions,
         "Patient journey prescriptions retrieved successfully", True)
_journey("procedures", PROCEDURE, journey.journey_procedures,
         "Patient journey procedures retrieved successfully")


# -- writes ------------------------------------------------------------------

@router.post(BASE, status_code=201)
async def create_appointment(request: Request, user: User = Depends(BOOK)):
    dto = check(await read_json(request), write_dto.CREATE)
    data = await run_in_threadpool(writes.create, request, user, dto)
    return success(data, "Appointment created successfully")


def _change(method: str, path: str, guard, validate, function, message: str) -> None:
    """A write on one appointment: id, then body, then the service."""

    async def endpoint(appointment_id: str, request: Request, user: User = Depends(guard)):
        _id(appointment_id)
        dto = validate(await read_json(request))
        data = await run_in_threadpool(function, request, user, appointment_id, dto)
        return success(data, message)

    router.add_api_route(path, endpoint, methods=[method], name=function.__name__)


_change("PATCH", ONE, BOOK, lambda body: check(body, write_dto.CREATE, partial=True),
        writes.update, "Appointment updated successfully")
_change("PATCH", ONE + "/status", BOOK, write_dto.status, writes.set_status,
        "Appointment status updated successfully")
_change("PATCH", ONE + "/status/start-unpaid", require_permission(PAY_KEY, BOOKING, EMR_KEY),
        lambda body: check(body, write_dto.UNPAID), writes.start_unpaid,
        "Consultation started without payment successfully")
_change("PUT", ONE + "/vitals", EMR, write_dto.vitals, writes.vitals,
        "Appointment vitals updated successfully")
_change("PATCH", ONE + "/reschedule", BOOK, lambda body: check(body, write_dto.RESCHEDULE),
        writes.reschedule, "Appointment rescheduled successfully")


_change("PUT", ONE + "/doctor-note", EMR, lambda body: check(body, write_dto.NOTE),
        extras.doctor_note, "Doctor note saved successfully")


def _add(path: str, guard, validate, function, message: str) -> None:
    """A POST that creates something under one appointment."""

    async def endpoint(appointment_id: str, request: Request, user: User = Depends(guard)):
        _id(appointment_id)
        dto = validate(await read_json(request))
        data = await run_in_threadpool(function, request, user, appointment_id, dto)
        return success(data, message)

    router.add_api_route(path, endpoint, methods=["POST"], status_code=201,
                         name=function.__name__)


_add(ONE + "/services", BOOK, write_dto.service, extras.add_service, "Service added successfully")
_add(ONE + "/series", BOOK, lambda body: check(body, write_dto.SERIES), extras.series,
     "Repeat course created successfully")
_add(ONE + "/referrals", EMR, lambda body: check(body, write_dto.CONSULTATION_REFERRAL),
     referral_writes.create_for_appointment, "Referral created successfully")


@router.delete(ONE + "/services/{service_id}")
def remove_service(appointment_id: str, service_id: str, request: Request,
                   user: User = Depends(BOOK)):
    if not is_uuid(appointment_id) or not is_uuid(service_id):
        raise bad_request("Validation failed (uuid is expected)")
    return success(extras.remove_service(request, user, appointment_id, service_id),
                   "Service removed successfully")


@router.post(BASE + "/referrals", status_code=201)
async def create_referral(request: Request, user: User = Depends(REFER)):
    dto = check(await read_json(request), write_dto.REFERRAL)
    data = await run_in_threadpool(referral_writes.create, request, user, dto)
    return success(data, "Appointment referral created successfully")


@router.patch(BASE + "/referrals/{referral_id}")
async def update_referral(referral_id: str, request: Request, user: User = Depends(REFER)):
    _id(referral_id)
    dto = check(await read_json(request), write_dto.REFERRAL, partial=True)
    data = await run_in_threadpool(referral_writes.update, request, user, referral_id, dto)
    return success(data, "Appointment referral updated successfully")


@router.patch(BASE + "/referrals/{referral_id}/status")
async def referral_status(referral_id: str, request: Request, user: User = Depends(REFER)):
    _id(referral_id)
    dto = write_dto.referral_status(await read_json(request))
    data = await run_in_threadpool(referral_writes.set_status, request, user, referral_id, dto)
    return success(data, "Appointment referral status updated successfully")


@router.patch(BASE + "/follow-ups/{appointment_id}")
async def update_follow_up(appointment_id: str, request: Request, user: User = Depends(BOOK)):
    _id(appointment_id)
    dto = check(await read_json(request), write_dto.FOLLOW_UP)
    data = await run_in_threadpool(extras.follow_up, request, user, appointment_id, dto)
    return success(data, "Appointment follow-up updated successfully")


# -- the visit's bill and linked procedures ----------------------------------

def _linked_write(method: str, path: str, guard, validate, function, message: str) -> None:
    """These routes bind a params class, so NestJS reports body faults before the id's."""

    async def endpoint(appointment_id: str, request: Request, user: User = Depends(guard)):
        body = await read_json(request) if validate else None
        dto = validate(body) if validate else None
        _id(appointment_id)
        args = (dto,) if validate else ()
        data = await run_in_threadpool(function, request, user, appointment_id, *args)
        return success(data, message)

    router.add_api_route(path, endpoint, methods=[method], name=function.__name__,
                         status_code=201 if method == "POST" else 200)


_linked_write("POST", ONE + "/bill", PAY, None, bill.open_bill, "Appointment bill ready")
_linked_write("GET", ONE + "/bill", PAY, None, bill.get_bill,
              "Appointment bill retrieved successfully")
_linked_write("POST", ONE + "/bill/items", PAY, bill_dto.bill_items, bill.add_items,
              "Charges added to the bill")
_linked_write("POST", ONE + "/payments", PAY, billing_dtos.split_payment, bill.collect,
              "Payment collected successfully")
_linked_write("PATCH", ONE + "/billing", PAY, bill_dto.billing_state, bill.set_state,
              "Appointment billing updated successfully")
_linked_write("PUT", ONE + "/procedures", EMR, bill_dto.procedures_body, bill.upsert_procedures,
              "Appointment procedures updated successfully")


@router.delete(ONE + "/bill/items/{item_id}")
def remove_bill_item(appointment_id: str, item_id: str, request: Request,
                     user: User = Depends(PAY)):
    check({"id": appointment_id, "itemId": item_id},
          {"id": Field(*uuid_value("id")), "itemId": Field(*uuid_value("itemId"))})
    return success(bill.remove_item(request, user, appointment_id, item_id),
                   "Charge removed from the bill")
