"""Report builder request validation schemas."""

import re

from app.core import dto
from app.core.pharmacy_http import choice, flag, list_of, uuid_field, whole
from app.common.pipes.validation import is_email
from app.modules.pharmacy_report_builder.entity import pharmacy_report_builder_registry_entity as registry
from app.modules.pharmacy_report_builder.service.pharmacy_report_builder_compiler_service import LIMITS

KEY = r"^[a-z][a-z0-9_]{0,39}$"
AGG_FIELD = r"^(\*|[a-z][a-z0-9_]{0,39})$"
AGG_ALIAS = r"^[a-zA-Z]{3,13}__[a-z0-9_]{1,40}$"
ISO = r"^\d{4}-\d{2}-\d{2}$"
FORMATS = ("csv",)
FREQUENCIES = ("daily", "weekly", "monthly")
PRESETS = ("yesterday", "last7", "lastMonth", "mtd")


def matches(key: str, pattern: str, each: bool = False) -> tuple:
    """@Matches: a string that fits."""
    prefix = "each value in " if each else ""
    return (lambda v: isinstance(v, str) and re.search(pattern, v) is not None,
            f"{prefix}{key} must match /{pattern}/ regular expression")


def is_string(key: str, each: bool = False) -> tuple:
    if each:
        return (lambda v: all(isinstance(x, str) for x in (v if isinstance(v, list) else [v])),
                f"each value in {key} must be a string")
    return (lambda v: isinstance(v, str), f"{key} must be a string")


def key_list(key: str, maximum: int, optional: bool = True) -> dto.Field:
    """@IsOptional @IsArray @ArrayMaxSize @IsString({each}) @Matches(KEY, {each})."""
    def each_match(v):
        return all(isinstance(x, str) and re.search(KEY, x) for x in
                   (v if isinstance(v, list) else [v]))

    return dto.Field(
        (each_match, f"each value in {key} must match /{KEY}/ regular expression"),
        is_string(key, True),
        (lambda v: isinstance(v, list) and len(v) <= maximum,
         f"{key} must contain no more than {maximum} elements"),
        (lambda v: isinstance(v, list), f"{key} must be an array"), optional=optional)


def pattern_field(key: str, pattern: str, optional: bool = False) -> dto.Field:
    return dto.Field(matches(key, pattern), is_string(key), optional=optional)


def email_list(key: str, optional: bool) -> dto.Field:
    def each(test):
        return lambda v: all(test(x) for x in (v if isinstance(v, list) else [v]))

    return dto.Field(
        (each(lambda x: isinstance(x, str) and len(x) <= 254),
         f"each value in {key} must be shorter than or equal to 254 characters"),
        (each(is_email), f"each value in {key} must be an email"),
        (lambda v: isinstance(v, list) and len(v) <= 10,
         f"{key} must contain no more than 10 elements"),
        (lambda v: isinstance(v, list) and len(v) >= 1,
         f"{key} must contain at least 1 elements"),
        (lambda v: isinstance(v, list), f"{key} must be an array"), optional=optional)


def nested(key: str, items: dict, optional: bool = False) -> dto.Field:
    """@ValidateNested() on one object; a missing one is left to the service."""
    return dto.Field((lambda v: v is None or isinstance(v, (list, dict)),
                      f"nested property {key} must be either object or array"),
                     optional=optional, items=items)


FILTER = {"field": pattern_field("field", KEY), "op": choice("op", registry.FILTER_OPS),
          "value": dto.Field(optional=True)}
AGGREGATE = {"field": pattern_field("field", AGG_FIELD),
             "fn": choice("fn", registry.AGGREGATE_FNS)}
SORT = {"field": pattern_field("field", KEY, True),
        "aggAlias": pattern_field("aggAlias", AGG_ALIAS, True),
        "dir": choice("dir", ("asc", "desc"))}
RUN = {"dataset": pattern_field("dataset", KEY),
       "columns": key_list("columns", LIMITS["maxColumns"], False),
       "filters": list_of("filters", FILTER, 0, LIMITS["maxFilters"], True),
       "groupBy": key_list("groupBy", LIMITS["maxGroupBy"]),
       "aggregates": list_of("aggregates", AGGREGATE, 0, LIMITS["maxAggregates"], True),
       "sort": list_of("sort", SORT, 0, LIMITS["maxSort"], True),
       "dateFrom": dto.Field(matches("dateFrom", ISO)), "dateTo": dto.Field(matches("dateTo", ISO)),
       "limit": whole("limit", 1, LIMITS["maxScreenRows"]), "branchId": uuid_field("branchId", True)}
VISIBILITY = ("private", "shared")


def _name(key: str, optional: bool) -> dto.Field:
    return dto.Field(
        (lambda v: isinstance(v, str) and len(v) <= 120,
         f"{key} must be shorter than or equal to 120 characters"),
        (lambda v: v is not None and v != "", f"{key} should not be empty"),
        is_string(key), optional=optional)


SAVE = {"name": _name("name", False), "visibility": choice("visibility", VISIBILITY),
        "spec": nested("spec", RUN)}
UPDATE = {"name": _name("name", True), "visibility": choice("visibility", VISIBILITY, True),
          "spec": nested("spec", RUN, True)}
RUN_SAVED = {"dateFrom": dto.Field(matches("dateFrom", ISO), optional=True),
             "dateTo": dto.Field(matches("dateTo", ISO), optional=True),
             "limit": whole("limit", 1, LIMITS["maxScreenRows"]),
             "branchId": uuid_field("branchId", True)}
EXPORT = {"format": choice("format", FORMATS),
          "dateFrom": dto.Field(matches("dateFrom", ISO), optional=True),
          "dateTo": dto.Field(matches("dateTo", ISO), optional=True)}
CREATE_SCHEDULE = {
    "reportDefinitionId": uuid_field("reportDefinitionId"),
    "frequency": choice("frequency", FREQUENCIES), "hour": whole("hour", 0, 23, False),
    "dayOfWeek": whole("dayOfWeek", 0, 6), "dayOfMonth": whole("dayOfMonth", 1, 28),
    "rangePreset": choice("rangePreset", PRESETS), "format": choice("format", FORMATS, True),
    "recipients": email_list("recipients", False), "enabled": flag("enabled")}
UPDATE_SCHEDULE = {
    "frequency": choice("frequency", FREQUENCIES, True), "hour": whole("hour", 0, 23),
    "dayOfWeek": whole("dayOfWeek", 0, 6), "dayOfMonth": whole("dayOfMonth", 1, 28),
    "rangePreset": choice("rangePreset", PRESETS, True), "format": choice("format", FORMATS, True),
    "recipients": email_list("recipients", True), "enabled": flag("enabled")}
