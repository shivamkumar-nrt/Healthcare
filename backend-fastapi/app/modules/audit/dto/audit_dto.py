"""Query validation schema for the audit log routes."""

from app.core import dto
from app.modules.audit.entity.audit_entity import VIEWS

QUERY = {
    "view": dto.Field(*dto.one_of("view", VIEWS), optional=True),
    "search": dto.Field((lambda v: isinstance(v, str), "search must be a string"), optional=True),
}
