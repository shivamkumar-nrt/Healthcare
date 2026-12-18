"""billing.dto.ts and subscription-management.dto.ts."""

from app.core.dto import Field, boolean, check, number, string, uuid_list, uuid_value
from app.core.iso8601 import date_string
from app.core.jsnum import to_number
from app.common.pipes.validation import is_email
from app.modules.billing.entity.billing_entity import METHODS


def _is_text(key: str) -> tuple:
    return (lambda v: isinstance(v, str), f"{key} must be a string")


def _text(key: str, maximum: int, optional: bool = True) -> Field:
    return Field(*string(key, maximum), optional=optional)


def _required(key: str, maximum: int) -> Field:
    """@IsString, @IsNotEmpty, @MaxLength."""
    length, is_string = string(key, maximum)
    return Field(length, (lambda v: v not in ("", None), f"{key} should not be empty"), is_string)


def _number(key: str, low, high=None, decimals: int | None = 2, optional: bool = False) -> Field:
    return Field(*number(key, low, high, decimals), optional=optional)


def _whole(key: str, low: int, high: int, optional: bool = False) -> Field:
    """@IsInt, @Min, @Max."""
    def is_number(v):
        return isinstance(v, (int, float)) and not isinstance(v, bool) and v == v

    return Field((lambda v: is_number(v) and v <= high, f"{key} must not be greater than {high}"),
                 (lambda v: is_number(v) and v >= low, f"{key} must not be less than {low}"),
                 (lambda v: is_number(v) and float(v).is_integer(),
                  f"{key} must be an integer number"), optional=optional)


def _method(key: str) -> Field:
    return Field((lambda v: v in METHODS,
                  f"{key} must be one of the following values: {', '.join(METHODS)}"),
                 _is_text(key))


def _uuid(key: str, optional: bool = True) -> Field:
    return Field(*uuid_value(key), optional=optional)


def _date(key: str, optional: bool = False) -> Field:
    return Field(*date_string(key), optional=optional)


def _list(key: str, items: dict, minimum: int, maximum: int | None = None) -> Field:
    """Bottom-up as class-validator reports them, the nested check last."""
    rules = [] if maximum is None else [
        (lambda v: isinstance(v, list) and len(v) <= maximum,
         f"{key} must contain no more than {maximum} elements")]
    rules += [
        (lambda v: isinstance(v, list) and len(v) >= minimum,
         f"{key} must contain at least {minimum} elements"),
        (lambda v: isinstance(v, list), f"{key} must be an array"),
        (lambda v: v is None or isinstance(v, (list, dict)),
         f"each value in nested property {key} must be either object or array")]
    return Field(*rules, items=items)


def convert(body, numbers: tuple = (), lists: dict | None = None):
    """@Type(() => Number), applied before the checks."""
    if not isinstance(body, dict):
        return {}
    body = dict(body)
    for key in numbers:
        if key in body:
            body[key] = to_number(body[key])
    for key, inner in (lists or {}).items():
        if isinstance(body.get(key), list):
            body[key] = [convert(item, inner) if isinstance(item, dict) else item
                         for item in body[key]]
    return body


def _validated(fields: dict, numbers: tuple = (), lists: dict | None = None):
    return lambda body: check(convert(body, numbers, lists), fields)


manual_payment = _validated({
    "amount": _number("amount", 0.01), "method": _method("method"),
    "notes": _text("notes", 1000)}, ("amount",))

split_payment = _validated({
    "payments": _list("payments", {
        "method": _method("method"), "amount": _number("amount", 0.01),
        "reference": _text("reference", 120)}, 1, 10),
    "notes": _text("notes", 1000)}, lists={"payments": ("amount",)})

create_invoice = _validated({
    "patientId": _uuid("patientId", False), "doctorId": _uuid("doctorId"),
    "appointmentId": _uuid("appointmentId"),
    "procedureBookingId": _uuid("procedureBookingId"),
    "invoiceDate": _date("invoiceDate"), "dueDate": _date("dueDate", True),
    "paymentMethod": _text("paymentMethod", 30),
    "discount": _number("discount", 0, optional=True),
    "tax": _number("tax", 0, optional=True), "notes": _text("notes", 3000),
    "finalize": Field(*boolean("finalize"), optional=True),
    "items": _list("items", {
        "code": _text("code", 60), "description": _required("description", 255),
        "qty": _number("qty", 1, decimals=0), "rate": _number("rate", 0.01),
        "amount": _number("amount", 0.01, optional=True),
        "taxRateId": _uuid("taxRateId")}, 1)},
    ("discount", "tax"), {"items": ("qty", "rate", "amount")})

waive = _validated({"reason": _required("reason", 1000)})
discount = _validated({"amount": _number("amount", 0.01),
                       "reason": _required("reason", 500)}, ("amount",))
verify_payment = _validated({
    "razorpayOrderId": _required("razorpayOrderId", 80),
    "razorpayPaymentId": _required("razorpayPaymentId", 80),
    "razorpaySignature": _required("razorpaySignature", 255),
    "paymentMethod": _text("paymentMethod", 30)})
refund = _validated({"amount": _number("amount", 0.01, optional=True),
                     "reason": _text("reason", 1000)}, ("amount",))
process_refund = _validated({"notes": _text("notes", 1000)})
reject_refund = _validated({"notes": _required("notes", 1000)})
export_ids = _validated({"invoiceIds": Field(*uuid_list("invoiceIds", 10_000))})
billable_visits = _validated({"patientId": _uuid("patientId", False)})

toggle_add_on = _validated({"enabled": Field(*boolean("enabled"))})
_PLAN = {"planId": _uuid("planId", False), "durationMonths": _whole("durationMonths", 1, 120)}
plan_order = _validated(_PLAN, ("durationMonths",))
_RAZORPAY = {key: _required(key, size) for key, size in (
    ("razorpayOrderId", 80), ("razorpayPaymentId", 80), ("razorpaySignature", 255))}
# class-validator reports a DTO's own fields before the ones it inherits.
verify_plan = _validated(
    {**_RAZORPAY, "paymentMethod": _text("paymentMethod", 40), **_PLAN}, ("durationMonths",))
billing_profile = _validated({
    "billingEmail": Field(
        (lambda v: isinstance(v, str) and len(v) <= 160,
         "billingEmail must be shorter than or equal to 160 characters"),
        (is_email, "billingEmail must be an email")),
    "companyName": _required("companyName", 160), "taxId": _text("taxId", 40),
    "billingAddress": _text("billingAddress", 255)})
payment_method = _validated({
    **_RAZORPAY, "type": _text("type", 40), "brand": _text("brand", 40),
    "last4": Field(
        (lambda v: isinstance(v, str) and len(v) == 4 and v.isascii() and v.isdigit(),
         r"last4 must match /^\d{4}$/ regular expression"),
        _is_text("last4"), optional=True),
    "expMonth": _whole("expMonth", 1, 12, True), "expYear": _whole("expYear", 2024, 2100, True),
    "holderName": _text("holderName", 160)}, ("expMonth", "expYear"))
