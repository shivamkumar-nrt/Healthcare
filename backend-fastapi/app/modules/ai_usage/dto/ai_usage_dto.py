"""AI usage request validation schemas."""

from app.core.dto import Field, boolean, integer, number, one_of, uuid_value
from app.modules.ai_usage.entity.ai_usage_entity import RATES


def _is_string(key: str, optional: bool = False) -> Field:
    return Field((lambda v: isinstance(v, str), f"{key} must be a string"), optional=optional)


def _rate(key: str, optional: bool = False) -> Field:
    return Field(*number(key, 0, decimals=None), optional=optional)


QUERY_FIELDS = {
    "period": Field(*one_of("period", ("daily", "weekly", "monthly")), optional=True),
    "from": _is_string("from", True),
    "to": _is_string("to", True),
    "tenantId": Field(*uuid_value("tenantId"), optional=True),
    "provider": _is_string("provider", True),
    "model": _is_string("model", True),
    "purpose": _is_string("purpose", True),
    "page": Field(*integer("page", 1), optional=True),
    "limit": Field(*integer("limit", 1, 100), optional=True),
}
CREATE_FIELDS = {
    **{key: _is_string(key) for key in ("provider", "model", "purpose", "currency")},
    **{key: _rate(key) for key in RATES},
    "isActive": Field(*boolean("isActive"), optional=True),
}
UPDATE_FIELDS = {
    "currency": _is_string("currency", True),
    **{key: _rate(key, True) for key in RATES},
    "isActive": Field(*boolean("isActive"), optional=True),
}
