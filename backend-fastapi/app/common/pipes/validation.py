"""Body validation with the messages users see from NestJS today.

FastAPI's own validation is not used: it would run before the permission check
and answer 422 with a different shape. Declare fields here instead; unknown
fields are rejected, and messages are class-validator's after humanizing.
"""

import json
import math
import re
from decimal import Decimal

from fastapi import Request

from app.common.filters.errors import bad_request

MISSING = object()


async def read_json(request: Request):
    raw = await request.body()
    if not raw:
        return {}
    try:
        return json.loads(raw)
    except ValueError:
        raise bad_request(
            "Some details are not filled in correctly. Check the form and try again."
        ) from None


def label(name: str) -> str:
    words = re.sub(r"Id$", "", name)
    words = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", words)
    words = re.sub(r"[_-]+", " ", words).strip().lower()
    return words[:1].upper() + words[1:]


class String:
    def __init__(self, max_length: int, required: bool = False, min_length: int = 0,
                 not_empty: bool = False):
        self.max_length, self.required = max_length, required
        self.min_length, self.not_empty = min_length, not_empty

    def convert(self, value):
        return value

    def check(self, name, value):
        if self.not_empty and (value is MISSING or value is None or value == ""):
            return f"{label(name)} is required."
        if not isinstance(value, str):
            return f"{label(name)} must be text."
        if len(value) < self.min_length:
            return f"{label(name)} must be at least {self.min_length} characters."
        if len(value) > self.max_length:
            return f"{label(name)} must be {self.max_length} characters or fewer."
        return None


class Boolean:
    required = False

    def convert(self, value):
        return value

    def check(self, name, value):
        return None if isinstance(value, bool) else f"{label(name)} must be yes or no."


class Rule:
    """A field with its own check: `test` says if the value is good."""

    def __init__(self, test, message, required: bool = False, is_text: bool = False):
        self.test, self.message = test, message
        self.required, self.is_text = required, is_text

    def convert(self, value):
        return value

    def check(self, name, value):
        if self.is_text and not isinstance(value, str):
            return f"{label(name)} must be text."
        return None if self.test(value) else self.message


class Number:
    def __init__(self, minimum: int, maximum: int, decimals: int, required: bool = False):
        self.minimum, self.maximum = minimum, maximum
        self.decimals, self.required = decimals, required

    def convert(self, value):
        """class-transformer's @Type(() => Number): null stays null."""
        if value is MISSING or value is None or isinstance(value, list):
            return value
        if isinstance(value, str) and not value.strip():
            return 0.0
        try:
            return float(value)
        except (TypeError, ValueError):
            return math.nan

    def check(self, name, value):
        if not isinstance(value, float) or not math.isfinite(value):
            return f"{label(name)} must be a number."
        if -Decimal(repr(value)).normalize().as_tuple().exponent > self.decimals:
            return f"{label(name)} must be a number."
        if value < self.minimum:
            return f"{label(name)} must be at least {self.minimum}."
        if value > self.maximum:
            return f"{label(name)} must be at most {self.maximum}."
        return None


def validate(body, fields: dict, partial: bool = False) -> dict:
    """Returns only the fields the client sent; raises one 400 listing every fault."""
    if not isinstance(body, dict):
        body = {}
    messages = [
        f"The form sent a field it should not ({label(key).lower()})."
        " Refresh the page and try again."
        for key in body
        if key not in fields
    ]
    result = {}
    for name, rule in fields.items():
        value = rule.convert(body.get(name, MISSING))
        # class-validator's @IsOptional: absent or null skips every check.
        skip = (partial or not rule.required) and (value is MISSING or value is None)
        if not skip:
            message = rule.check(name, value)
            if message:
                messages.append(message)
        if value is not MISSING:
            result[name] = value
    if messages:
        raise bad_request(" ".join(dict.fromkeys(messages)))
    return result


class Checks:
    """A field with several validators, reported the way NestJS reports them.

    `rules` are (test, raw class-validator message, message as users see it, rank),
    listed in the order class-validator runs them. Rank 0 is "required", 1 "wrong
    kind of value", 2 the rest; only the lowest failing rank is reported.
    """

    def __init__(self, *rules: tuple, required: bool = False):
        self.rules, self.required = rules, required

    def convert(self, value):
        return value

    def failed(self, value) -> list[tuple]:
        return [rule for rule in self.rules if not rule[0](value)]

    def check(self, name, value):
        failed = self.failed(value)
        if not failed:
            return None
        best = min(rule[3] for rule in failed)
        return " ".join(dict.fromkeys(rule[2] for rule in failed if rule[3] == best))


def is_india_phone(value) -> bool:
    if not isinstance(value, str):
        return False
    digits = re.sub(r"[^0-9]", "", value)
    return len(digits) == 10 or (digits.startswith("91") and len(digits) == 12)


_EMAIL_USER = re.compile(r"[a-z0-9!#$%&'*+\-/=?^_`{|}~¡-퟿豈-﷏ﷰ-￯]+",
                         re.IGNORECASE)
_EMAIL_QUOTED = re.compile(
    r"([\s\x01-\x08\x0b\x0c\x0e-\x1f\x7f\x21\x23-\x5b\x5d-\x7e -퟿豈-﷏ﷰ-￯]"
    r"|(\\[\x01-\x09\x0b\x0c\x0d-\x7f -퟿豈-﷏ﷰ-￯]))*",
    re.IGNORECASE)
_TLD = re.compile(
    r"([a-z¡-¨ª-퟿豈-﷏ﷰ-￯]{2,}|xn[a-z0-9-]{2,})", re.IGNORECASE)


def is_email(value) -> bool:
    """validator.js isEmail with its default options, as class-validator calls it."""
    if not isinstance(value, str) or len(value) > 254:
        return False
    user, at, domain = value.rpartition("@")
    if not at or len(user.encode()) > 64 or len(domain.encode()) > 254:
        return False
    labels = domain.split(".")
    if len(labels) < 2 or not _TLD.fullmatch(labels[-1]):
        return False
    for part in labels:
        if (len(part) > 63 or not re.fullmatch(r"[a-z¡-￿0-9-]+", part, re.IGNORECASE)
                or re.search("[！-～]", part) or part.startswith("-") or part.endswith("-")):
            return False
    if user.startswith('"'):
        return bool(_EMAIL_QUOTED.fullmatch(user[1:-1]))
    return all(_EMAIL_USER.fullmatch(part) for part in user.split("."))
