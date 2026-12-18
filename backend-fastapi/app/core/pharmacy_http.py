"""Field shorthands and the request steps the pharmacy routers share."""

from fastapi import Request

from app.core import dto
from app.common.guards.auth import User
from app.core.dto import Field
from app.core.nest_rules import uuid_value
from app.core.pharmacy_scope import scoped_query
from app.core.pharmacy_values import convert, date_value, plain
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json


def uuid_field(key: str, optional: bool = False) -> Field:
    return Field(*uuid_value(key), optional=optional)


def text_field(key: str, maximum: int, optional: bool = True, minimum: int = 0) -> Field:
    return Field(*dto.string(key, maximum, minimum), optional=optional)


def date_field(key: str, optional: bool = False) -> Field:
    return Field(*date_value(key), optional=optional)


def money(key: str, optional: bool = True, low=0, high=None, decimals=2) -> Field:
    return Field(*dto.number(key, low, high, decimals), optional=optional)


def whole(key: str, low: int, high: int | None = None, optional: bool = True) -> Field:
    return Field(*dto.integer(key, low, high), optional=optional)


def flag(key: str, optional: bool = True) -> Field:
    return Field(*dto.boolean(key), optional=optional)


def choice(key: str, values: tuple, optional: bool = False) -> Field:
    """@IsIn, which lists its values (unlike @IsEnum)."""
    return Field(*dto.one_of(key, values), optional=optional)


def list_of(key: str, items: dict, minimum: int = 0, maximum: int | None = None,
            optional: bool = False) -> Field:
    """@IsArray @ArrayMinSize @ArrayMaxSize @ValidateNested({ each: true })."""
    rules = []
    if maximum is not None:
        rules.append((lambda v: isinstance(v, list) and len(v) <= maximum,
                      f"{key} must contain no more than {maximum} elements"))
    if minimum:
        rules.append((lambda v: isinstance(v, list) and len(v) >= minimum,
                      f"{key} must contain at least {minimum} elements"))
    rules.append((lambda v: isinstance(v, list), f"{key} must be an array"))
    rules.append((lambda v: v is None or isinstance(v, (list, dict)),
                  f"each value in nested property {key} must be either object or array"))
    return Field(*rules, optional=optional, items=items)


def query_dto(request: Request, user: User, fields: dict | None = None, **casts) -> dict:
    """The branch interceptor, then the route's @Query DTO (`fields` None: it has none)."""
    with request.app.state.engine.connect() as conn:
        query = scoped_query(conn, request, user, bool(fields) and "branchId" in fields)
    return query if fields is None else dto.check(convert(query, **casts), fields)


async def read_body(request: Request, fields: dict, nested: dict | None = None,
                    **casts) -> dict:
    """The converted and validated body. `nested` maps a list or object key to its casts."""
    body = convert(await read_json(request), **casts)
    for key, inner in (nested or {}).items():
        value = body.get(key)
        if isinstance(value, list):
            body[key] = [convert(x, **inner) if isinstance(x, dict) else x for x in value]
        elif isinstance(value, dict):
            body[key] = convert(value, **inner)
    return dto.check(body, fields)


def ok(data, message: str) -> dict:
    return success(plain(data), message)
