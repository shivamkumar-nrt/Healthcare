"""Request validation for the visit's bill and the procedures linked in consultation."""

from app.core.dto import Field, check, enum_of, integer, string, uuid_value
from app.core.iso8601 import date_string
from app.modules.billing.dto import billing_dto as dtos
from app.modules.procedure_workflow.dto.procedure_workflow_dto import ANESTHESIA_TYPES, STATUSES

PAY_STATES = ("paid", "unpaid")


def _text(key: str, maximum: int) -> Field:
    return Field(*string(key, maximum), optional=True)


def _required_uuid(key: str) -> Field:
    return Field(*uuid_value(key))


def _optional_uuid(key: str) -> Field:
    return Field(*uuid_value(key), optional=True)


# ── DTOs ────────────────────────────────────────────────────────────────────

def bill_items(body) -> dict:
    fields = {"items": dtos._list("items", {
        "description": dtos._required("description", 255),
        "qty": dtos._whole("qty", 1, 1000), "rate": dtos._number("rate", 0.01),
        "taxRateId": _optional_uuid("taxRateId")}, 1, 50)}
    return check(dtos.convert(body, lists={"items": ("qty", "rate")}), fields)


def billing_state(body) -> dict:
    return check(body, {
        "paymentState": Field(*enum_of("paymentState", PAY_STATES)),
        "paymentMethod": Field(*enum_of("paymentMethod", dtos.METHODS), optional=True),
        "reason": _text("reason", 1000)})


_PROCEDURE = {
    "scheduledCaseId": _optional_uuid("scheduledCaseId"),
    "procedureBookingId": _optional_uuid("procedureBookingId"),
    "packageItemIndex": Field(*integer("packageItemIndex", 1), optional=True),
    "procedureId": _required_uuid("procedureId"), "doctorId": _required_uuid("doctorId"),
    "branchId": _required_uuid("branchId"), "roomId": _optional_uuid("roomId"),
    "roomLabel": _text("roomLabel", 120),
    "scheduledDate": Field(*date_string("scheduledDate")),
    "scheduledTime": Field(*string("scheduledTime", 10)),
    "status": Field(*enum_of("status", STATUSES), optional=True),
    "consentStatus": _text("consentStatus", 40),
    "anesthesiaType": Field(*enum_of("anesthesiaType", ANESTHESIA_TYPES), optional=True),
    "anesthesiologist": _text("anesthesiologist", 255),
    "specialInstructions": _text("specialInstructions", 4000),
}


def procedures_body(body) -> dict:
    return check(body, {"items": Field(
        (lambda v: isinstance(v, list), "items must be an array"),
        (lambda v: v is None or isinstance(v, (list, dict)),
         "each value in nested property items must be either object or array"),
        optional=True, items=_PROCEDURE)})
