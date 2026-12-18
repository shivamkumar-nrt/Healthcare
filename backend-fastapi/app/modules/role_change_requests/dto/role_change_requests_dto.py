"""Request and query validation schemas for role change requests."""

from app.core import dto
from app.core.nest_rules import uuid_value
from app.modules.role_change_requests.entity.role_change_requests_entity import STATUSES


def trimmed(body) -> dict:
    """class-transformer runs before validation."""
    body = body if isinstance(body, dict) else {}
    return {k: v.strip() if k in ("reason", "note") and isinstance(v, str) else v
            for k, v in body.items()}


def _reason(key: str, message: str) -> tuple:
    return (
        (lambda v: isinstance(v, str) and len(v) <= 1000,
         f"{key} must be shorter than or equal to 1000 characters"),
        (lambda v: isinstance(v, str) and len(v) >= 3, message),
        (lambda v: isinstance(v, str), f"{key} must be a string"),
    )


CREATE = {
    "requestedRoleId": dto.Field(*uuid_value("requestedRoleId")),
    "reason": dto.Field(*_reason("reason", "Tell the Director why you need this role.")),
}
APPROVE = {"note": dto.Field(*dto.string("note", 1000), optional=True)}
REJECT = {"note": dto.Field(*_reason("note", "Give the member a reason."))}
QUERY = {"status": dto.Field(
    (lambda v: v in STATUSES,
     f"status must be one of the following values: {', '.join(STATUSES)}"),
    optional=True)}
