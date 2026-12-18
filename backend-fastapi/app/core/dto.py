"""DTO validation the way NestJS's ValidationPipe reports it.

A field lists (test, raw class-validator message) pairs in the order
class-validator runs them: the decorators bottom-up. The raw messages are then
reworded by a port of validation-message.ts.
"""

import math
import re
from decimal import Decimal

from app.common.guards.auth import is_uuid
from app.common.filters.errors import bad_request
from app.common.pipes.validation import label

_SIMPLE = {
    "must be an integer number": "must be a whole number",
    "must be a number conforming to the specified constraints": "must be a number",
    "should not be empty": "is required",
    "must be a string": "must be text",
    "must be an email": "must be a valid email address",
    "must be a boolean value": "must be yes or no",
    "must be a valid ISO 8601 date string": "must be a valid date",
    "must be a Date instance": "must be a valid date",
    "must be a positive number": "must be greater than 0",
    "must be an array": "must be a list",
    "must be an object": "is not filled in correctly",
    "must be a valid phone number": "must be a valid phone number",
    "must be a URL address": "must be a valid web address",
}
_PATTERNS = (
    (r"must not be less than (\S+)", "must be at least {}"),
    (r"must not be greater than (\S+)", "must be at most {}"),
    (r"must be shorter than or equal to (\d+) characters", "must be {} characters or fewer"),
    (r"must be longer than or equal to (\d+) characters", "must be at least {} characters"),
    (r"must be one of the following values: (.+)", "must be one of: {}"),
)
_TYPE_RULE = re.compile(
    r" (must be an integer number|must be a number conforming to the specified constraints"
    r"|must be a string|must be a boolean value|must be a valid ISO 8601 date string"
    r"|must be a Date instance|must be an array)\Z"
)


def _field_label(path: str) -> str:
    parts = [p for p in path.split(".") if not p.isdigit()]
    return label(parts[-1] if parts else path)


def _predicate(rule: str, path: str = "") -> str | None:
    if rule in _SIMPLE:
        return _SIMPLE[rule]
    if rule == "must be a UUID":
        return "is not a valid selection" if path.endswith("Id") else "is not valid"
    for pattern, wording in _PATTERNS:
        match = re.fullmatch(pattern, rule)
        if match:
            return wording.format(match[1])
    if re.fullmatch(r"must match .+ regular expression", rule):
        return "is not in the right format"
    return None


def _sentence(value: str) -> str:
    value = value.strip()
    return value if value.endswith((".", "!", "?")) else f"{value}."


def humanize(message: str) -> str:
    match = re.fullmatch(r"property (\S+) should not exist", message)
    if match:
        return (f"The form sent a field it should not ({_field_label(match[1]).lower()})."
                " Refresh the page and try again.")
    match = re.fullmatch(r"each value in (\S+) (.+)", message)
    if match:
        said = _predicate(match[2]) or match[2]
        return _sentence(f"Each entry in {_field_label(match[1]).lower()} {said}")
    match = re.fullmatch(r"(\S+) (.+)", message)
    if match:
        said = _predicate(match[2], match[1])
        if said:
            return _sentence(f"{_field_label(match[1])} {said}")
    return message


def humanize_all(messages: list[str]) -> str:
    """One reason per field: required, then the wrong kind of value, then the rest."""
    def rank(message):
        if message.endswith(" should not be empty"):
            return 0
        return 1 if _TYPE_RULE.search(message) else 2

    best: dict[str, int] = {}
    for message in messages:
        key = message.split(" ")[0]
        best[key] = min(best.get(key, 2), rank(message))
    kept = [m for m in messages if rank(m) == best[m.split(" ")[0]]]
    return " ".join(dict.fromkeys(humanize(m) for m in kept))


class Field:
    """`optional` is @IsOptional: absent or null skips every check.
    `items` validates each object of a list (@ValidateNested)."""

    def __init__(self, *rules: tuple, optional: bool = False, items: dict | None = None):
        self.rules, self.optional, self.items = rules, optional, items


def is_number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _decimals(value) -> int:
    return max(0, -Decimal(repr(value)).normalize().as_tuple().exponent)


def number(key: str, low, high=None, decimals: int | None = 2) -> tuple:
    """@IsNumber, @Min, @Max. `high` / `decimals` None leave that check out."""
    rules = [] if high is None else [
        (lambda v: is_number(v) and v <= high, f"{key} must not be greater than {high}")]
    rules.append((lambda v: is_number(v) and v >= low, f"{key} must not be less than {low}"))
    rules.append((lambda v: is_number(v) and (decimals is None or _decimals(v) <= decimals),
                  f"{key} must be a number conforming to the specified constraints"))
    return tuple(rules)


def integer(key: str, low: int, high: int | None = None) -> tuple:
    rules = [] if high is None else [
        (lambda v: is_number(v) and v <= high, f"{key} must not be greater than {high}")]
    rules.append((lambda v: is_number(v) and v >= low, f"{key} must not be less than {low}"))
    rules.append((lambda v: is_number(v) and float(v).is_integer(),
                  f"{key} must be an integer number"))
    return tuple(rules)


def string_list(key: str, maximum_items: int, maximum_length: int) -> tuple:
    def each(test):
        return lambda value: all(test(v) for v in (value if isinstance(value, list) else [value]))

    return (
        (each(lambda v: isinstance(v, str) and len(v) <= maximum_length),
         f"each value in {key} must be shorter than or equal to {maximum_length} characters"),
        (each(lambda v: isinstance(v, str)), f"each value in {key} must be a string"),
        (lambda v: isinstance(v, list) and len(v) <= maximum_items,
         f"{key} must contain no more than {maximum_items} elements"),
        (lambda v: isinstance(v, list), f"{key} must be an array"),
    )


def string(key: str, maximum: int, minimum: int = 0) -> tuple:
    rules = [(lambda v: isinstance(v, str) and len(v) <= maximum,
              f"{key} must be shorter than or equal to {maximum} characters")]
    if minimum:
        rules.append((lambda v: isinstance(v, str) and len(v) >= minimum,
                      f"{key} must be longer than or equal to {minimum} characters"))
    rules.append((lambda v: isinstance(v, str), f"{key} must be a string"))
    return tuple(rules)


def boolean(key: str) -> tuple:
    return ((lambda v: isinstance(v, bool), f"{key} must be a boolean value"),)


def uuid_value(key: str) -> tuple:
    return ((lambda v: isinstance(v, str) and is_uuid(v), f"{key} must be a UUID"),)


def one_of(key: str, values: tuple) -> tuple:
    return ((lambda v: v in values,
             f"{key} must be one of the following values: {', '.join(values)}"),)


def uuid_list(key: str, maximum: int) -> tuple:
    def all_uuids(value):
        values = value if isinstance(value, list) else [value]
        return all(isinstance(v, str) and is_uuid(v) for v in values)

    return (
        (all_uuids, f"each value in {key} must be a UUID"),
        (lambda v: isinstance(v, list) and len(v) <= maximum,
         f"{key} must contain no more than {maximum} elements"),
        (lambda v: isinstance(v, list), f"{key} must be an array"),
    )


def object_list(key: str, maximum: int) -> tuple:
    """For a `Field` with `items`."""
    return (
        (lambda v: isinstance(v, list) and len(v) <= maximum,
         f"{key} must contain no more than {maximum} elements"),
        (lambda v: isinstance(v, list), f"{key} must be an array"),
        # class-validator runs the nested check after the others.
        (lambda v: v is None or isinstance(v, (list, dict)),
         f"each value in nested property {key} must be either object or array"),
    )


def _nested(name: str, value, items: dict, path: str) -> list[str]:
    if isinstance(value, dict):
        return _errors(value, items, False, f"{path}{name}.")
    messages = []
    for index, item in enumerate(value):
        if isinstance(item, dict):
            messages += _errors(item, items, False, f"{path}{name}.{index}.")
        elif not isinstance(item, list):
            messages.append(f"{path}{name}.each value in nested property {name}"
                            " must be either object or array")
    return messages


def _errors(body: dict, fields: dict, partial: bool, path: str) -> list[str]:
    messages = [f"{path}property {key} should not exist" for key in body if key not in fields]
    for name, field in fields.items():
        value = body.get(name)
        if value is None and (field.optional or partial):
            continue
        if field.items and isinstance(value, (list, dict)):
            nested = _nested(name, value, field.items, path)
            if nested:
                messages += nested
                if not path:  # NestJS keeps a list's own faults only below the top level
                    continue
        for test, message in field.rules:
            if not test(value):
                messages.append(path + message)
    return messages


def faults(body: dict, fields: dict, partial: bool = False) -> list[str]:
    """Raw class-validator messages, as an import row reports the first of them."""
    return _errors(body, fields, partial, "")


def check(body, fields: dict, partial: bool = False) -> dict:
    """The body, which holds only known fields, or one 400 listing every fault."""
    body = body if isinstance(body, dict) else {}
    messages = faults(body, fields, partial)
    if messages:
        raise bad_request(humanize_all(messages))
    return body


def enum_of(key: str, values: tuple) -> tuple:
    """@IsEnum given an array: class-validator lists no values for one, so
    neither does the message NestJS sends."""
    return ((lambda v: v in values, f"{key} must be one of the following values: "),)
