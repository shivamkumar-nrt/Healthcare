"""Guards, DTO building blocks and list pagination shared by the blood bank routers."""

from collections.abc import Callable
from datetime import datetime

from fastapi import Request

from app.core import dto
from app.core.blood_bank import db
from app.core.dto import Field
from app.common.filters.errors import bad_request as _bad_request
from app.common.guards.permission_guard import require_permission
from app.core.jsdate import is_iso8601
from app.core.jsnum import to_number
from app.core.nest_rules import params_dto, query_object
from app.common.pipes.pagination import Config, paginate, parse_query
from app.core.tenant_context import with_tenant
from app.common.pipes.validation import is_email


def guard(*keys: str):
    """JwtAuthGuard, TenantMismatchGuard, PermissionGuard (any of `keys`), tenant required."""
    return with_tenant(require_permission(*keys))


def bad_request(message: str):
    """A service's BadRequestException: NestJS's filter rewords these like DTO faults."""
    return _bad_request(dto.humanize(message))


def id_param(value: str, name: str = "id") -> str:
    """`@Param() params: {id}` with @IsUUID."""
    params_dto(**{name: value})
    return value


# --- class-transformer transforms -------------------------------------------

def trim(value):
    return value.strip() if isinstance(value, str) else value


def upper_trim(value):
    return value.strip().upper() if isinstance(value, str) else value


def prepare(body, changes: dict) -> dict:
    """Applies @Transform / @Type to the keys that were sent."""
    body = dict(body) if isinstance(body, dict) else {}
    for key, change in changes.items():
        if key in body:
            body[key] = change(body[key])
    return body


def check(body, fields: dict, changes: dict | None = None, partial: bool = False) -> dict:
    """ValidationPipe: transform, then validate. `partial` is PartialType (null skips too)."""
    return dto.check(prepare(body, changes or {}), fields, partial)


def check_query(request: Request, fields: dict, changes: dict | None = None) -> dict:
    """@Query() with a DTO: unknown keys are refused."""
    return check(query_object(request), fields, changes)


# --- validators not in app.core.dto (rules run bottom-up, as dto expects) ----

def required_text(key: str, maximum: int) -> Field:
    """@IsString @IsNotEmpty @MaxLength; pass `trim` in changes."""
    longest, is_string = dto.string(key, maximum)
    not_empty = (lambda v: v is not None and v != "", f"{key} should not be empty")
    return Field(longest, not_empty, is_string)


def optional_text(key: str, maximum: int) -> Field:
    return Field(*dto.string(key, maximum), optional=True)


def uuid_field(key: str, optional: bool = False) -> Field:
    return Field(*dto.uuid_value(key), optional=optional)


def one_of_field(key: str, values: tuple, optional: bool = False) -> Field:
    return Field(*dto.one_of(key, values), optional=optional)


def int_field(key: str, low: int, high: int | None = None, optional: bool = True) -> Field:
    """@IsInt @Min @Max; pass `to_number` in changes for @Type(() => Number)."""
    return Field(*dto.integer(key, low, high), optional=optional)


def object_value(key: str) -> tuple:
    return ((lambda v: isinstance(v, dict), f"{key} must be an object"),)


def email_value(key: str, maximum: int) -> tuple:
    return (
        (lambda v: isinstance(v, str) and len(v) <= maximum,
         f"{key} must be shorter than or equal to {maximum} characters"),
        (is_email, f"{key} must be an email"),
    )


def iso_date(key: str) -> tuple:
    """@IsDateString / @IsISO8601."""
    return ((is_iso8601, f"{key} must be a valid ISO 8601 date string"),)


def matches(key: str, pattern, message: str) -> tuple:
    """@Matches(pattern, {message}); `pattern` is a compiled regex."""
    return ((lambda v: isinstance(v, str) and bool(pattern.search(v)), message),)


def page_fields(search_max: int = 80, trim_search: bool = True) -> tuple[dict, dict]:
    """(fields, changes) of the BloodBank{Flow,Stock,Logistics}PageQueryDto base.
    Flow and logistics trim `search` (80); the stock DTO does not (60)."""
    fields = {
        "page": int_field("page", 1),
        "limit": int_field("limit", 1, 100),
        "sortBy": optional_text("sortBy", 60),
        "search": optional_text("search", search_max),
    }
    changes = {"page": to_number, "limit": to_number}
    if trim_search:
        changes["search"] = trim
    return fields, changes


# --- lists ------------------------------------------------------------------

def page_config(*, sortable: tuple, searchable: tuple, default_sort: tuple,
                filterable: dict | None = None, default_limit: int = 25,
                max_limit: int = 100) -> Config:
    """A PaginateConfig over the columns of the listed table (aliased `t`).
    `filterable` maps a column to its operators: ("$eq", "$in", "$null")."""
    names = {*sortable, *searchable, *(filterable or {})}
    return Config(columns={n: f't."{n}"' for n in names}, sortable=sortable,
                  searchable=searchable, default_sort=default_sort,
                  filterable=filterable or {}, default_limit=default_limit, max_limit=max_limit)


def list_page(conn, request: Request, config: Config, table: str, tenant_id: str,
              mapper: Callable[[dict], dict] | None = None, *, where: tuple = (),
              params: dict | None = None, select: str = "t.*", source: str | None = None,
              deleted: bool = False) -> tuple[list, dict, dict]:
    """nestjs-paginate over one tenant table: (data, meta, links) for `response.paginated`.
    `where` clauses and `source` joins refer to the listed table as `t`; `params` are
    scalars (for IN, write one mark per value)."""
    clauses = ['t."tenantId" = :tenant', *([] if deleted else ['t."deletedAt" IS NULL']), *where]
    values = {k: db.to_local(v) if isinstance(v, datetime) else v
              for k, v in (params or {}).items()}
    found, meta, links = paginate(conn, parse_query(request), config, select=select,
                                  source=source or f"{table} t", where=clauses,
                                  params={**values, "tenant": tenant_id})
    data = [{k: db.read_value(k, v) for k, v in item.items()} for item in found]
    return ([mapper(item) for item in data] if mapper else data), meta, links
