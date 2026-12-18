"""Request validation schemas and import-row rules for branches."""

import re

from app.core import tabular
from app.common.pipes.validation import (
    Boolean,
    Checks,
    is_email,
    is_india_phone,
)
from app.modules.branches.entity.branches_entity import ADDRESS, TYPES

POSTAL_CODE = re.compile(r"(?=.*[0-9])[A-Za-z0-9][A-Za-z0-9 -]{2,9}")


def _max(key: str, label: str, length: int) -> tuple:
    return (lambda v: isinstance(v, str) and len(v) <= length,
            f"{key} must be shorter than or equal to {length} characters",
            f"{label} must be {length} characters or fewer.", 2)


def _min(key: str, label: str, length: int) -> tuple:
    return (lambda v: isinstance(v, str) and len(v) >= length,
            f"{key} must be longer than or equal to {length} characters",
            f"{label} must be at least {length} characters.", 2)


def _text(key: str, label: str) -> tuple:
    return (lambda v: isinstance(v, str), f"{key} must be a string", f"{label} must be text.", 1)


def _custom(test, message: str) -> tuple:
    """A message the NestJS developer wrote is shown unchanged."""
    return (test, message, message, 2)


def _ranged(key: str, label: str, low: int, high: int) -> Checks:
    return Checks(_max(key, label, high), _min(key, label, low), _text(key, label), required=True)


def _short(key: str, label: str, length: int) -> Checks:
    return Checks(_max(key, label, length), _text(key, label))


def _given(v) -> bool:
    return v not in ("", None) and type(v).__name__ != "object"


def _email_rules(key: str, label: str) -> tuple:
    return (_max(key, label, 255),
            (is_email, f"{key} must be an email", f"{label} must be a valid email address.", 2))


def _phone_rules(key: str, label: str) -> tuple:
    return (_custom(is_india_phone, f"{key} must be a valid Indian phone number."),
            _max(key, label, 40))


TYPE_LIST = ", ".join(TYPES)
ZIP_FORMAT = _custom(lambda v: isinstance(v, str) and bool(POSTAL_CODE.fullmatch(v)),
                     "zip must be a valid ZIP / postal code.")

# In the DTO's declaration order, which is the order faults are listed in.
CREATE_FIELDS = {
    "name": _ranged("name", "Name", 2, 120),
    "code": _short("code", "Code", 40),
    "type": Checks((lambda v: v in TYPES,
                    f"type must be one of the following values: {TYPE_LIST}",
                    f"Type must be one of: {TYPE_LIST}.", 2), required=True),
    "street": _ranged("street", "Street", 2, 255),
    "city": _ranged("city", "City", 2, 120),
    "state": _ranged("state", "State", 2, 120),
    "zip": Checks(ZIP_FORMAT, _max("zip", "Zip", 40), _min("zip", "Zip", 2), _text("zip", "Zip"),
                  required=True),
    "country": _ranged("country", "Country", 2, 120),
    "phone": Checks(*_phone_rules("phone", "Phone"), _custom(_given, "phone is required."),
                    _text("phone", "Phone"), required=True),
    "email": Checks(*_email_rules("email", "Email"), _custom(_given, "email is required."),
                    required=True),
    "operatingHours": _short("operatingHours", "Operating hours", 120),
    "managerName": _short("managerName", "Manager name", 120),
    "managerEmail": Checks(*_email_rules("managerEmail", "Manager email")),
    "managerPhone": Checks(*_phone_rules("managerPhone", "Manager phone"),
                           _text("managerPhone", "Manager phone")),
    "description": _short("description", "Description", 1000),
    "isPrimary": Boolean(),
    "isActive": Boolean(),
}

# The update DTO declares zip, phone and email itself, so their faults come first.
UPDATE_FIELDS = {
    "zip": Checks(_max("zip", "Zip", 40), _min("zip", "Zip", 2), _text("zip", "Zip")),
    "phone": Checks(*_phone_rules("phone", "Phone"), _text("phone", "Phone")),
    "email": Checks(*_email_rules("email", "Email")),
    **{k: v for k, v in CREATE_FIELDS.items() if k not in ("zip", "phone", "email")},
}


def import_fault(dto: dict) -> str | None:
    """The first class-validator message, unreworded, as the import screen shows it."""
    for name, rule in CREATE_FIELDS.items():
        if isinstance(rule, Boolean) or (not rule.required and name not in dto):
            continue
        failed = rule.failed(dto.get(name))
        if failed:
            return failed[0][1]
    return None




def import_row(row: dict) -> dict:
    """Blank optional cells are left out, so an update keeps what is stored."""
    cell = lambda key: tabular.text_of(row.get(tabular.header_key(key), ""))
    dto = {key: cell(key) for key in ("name", "type", *ADDRESS, "phone", "email")}
    for key in ("code", "operatingHours", "managerName", "managerEmail", "managerPhone",
                "description"):
        if cell(key).strip():
            dto[key] = cell(key).strip()
    for key in ("isPrimary", "isActive"):
        flag = cell(key).strip().lower()
        if flag:
            dto[key] = flag in ("true", "1", "yes", "y", "active")
    return dto
