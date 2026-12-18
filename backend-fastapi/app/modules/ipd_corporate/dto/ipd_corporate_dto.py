"""Request validation schemas for corporate sponsors."""

import re

from app.core.dto import Field, boolean, integer, number, one_of, string, uuid_value
from app.core.jsnum import to_number
from app.common.pipes.validation import is_email
from app.modules.ipd_corporate.entity import ipd_corporate_entity as entity


def _text(key: str, maximum: int, minimum: int = 0, optional: bool = True) -> Field:
    return Field(*string(key, maximum, minimum), optional=optional)


def _match(key: str, pattern: str, message: str) -> Field:
    return Field((lambda v: isinstance(v, str) and bool(re.fullmatch(pattern, v)), message),
                 (lambda v: isinstance(v, str), f"{key} must be a string"), optional=True)


COMPANY = {
    "id": Field(*uuid_value("id"), optional=True),
    "code": _text("code", 30, 2, optional=False),
    "name": _text("name", 150, 3, optional=False),
    "gstin": _match("gstin", entity.GSTIN, "The GSTIN is not in the right format"),
    "billingAddress": _text("billingAddress", 500),
    "contactName": _text("contactName", 100),
    "contactEmail": Field(
        (lambda v: isinstance(v, str) and len(v) <= 150,
         "contactEmail must be shorter than or equal to 150 characters"),
        (is_email, "contactEmail must be an email"), optional=True),
    "contactPhone": _match("contactPhone", r"[0-9+\-() ]{6,20}", "Enter a valid phone number"),
    "creditDays": Field(*integer("creditDays", 0, 365), optional=True),
    "isActive": Field(*boolean("isActive"), optional=True),
}
LINK = {
    "corporateId": Field(*uuid_value("corporateId")),
    "employeeId": _text("employeeId", 50, 1, optional=False),
    "relation": Field(*one_of("relation", entity.RELATIONS)),
    "employeeName": _text("employeeName", 150),
    "authorisationRef": _text("authorisationRef", 100),
    "coverLimit": Field(*number("coverLimit", 1, 100000000), optional=True),
}
REMOVE = {"reason": _text("reason", 500, 5, optional=False)}
LIST = {"all": Field(optional=True)}
RECEIVABLES = {
    "corporateId": Field(*uuid_value("corporateId"), optional=True),
    "branchId": Field(*uuid_value("branchId"), optional=True),
}
# @Transform(emptyToUndefined): a null or blank value counts as not sent.
BLANKABLE = ("billingAddress", "contactName", "contactEmail", "contactPhone", "employeeName",
             "authorisationRef")


def prepare(body, fields: dict):
    if not isinstance(body, dict):
        return body
    body = dict(body)
    for key in BLANKABLE:
        if key in body and key in fields:
            value = body[key]
            if value is None or (isinstance(value, str) and not value.strip()):
                del body[key]
    if "gstin" in body and "gstin" in fields:
        value = body["gstin"]
        if isinstance(value, str) and value.strip():
            body["gstin"] = value.strip().upper()
        else:
            del body["gstin"]
    for key in ("creditDays", "coverLimit"):
        if key in body and key in fields:
            body[key] = to_number(body[key])
    # @Type runs before the transform, so a blank cover limit is 0, not "none".
    if body.get("coverLimit", 0) is None:
        del body["coverLimit"]
    return body
