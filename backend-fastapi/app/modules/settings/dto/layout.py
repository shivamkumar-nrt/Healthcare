"""Request validation schema for settings/consultation-layout."""

from app.core.dto import Field
from app.modules.settings.entity.layout import PRINT_TEMPLATES

FIELDS = {
    "sections": Field((lambda v: isinstance(v, dict), "sections must be an object")),
    "printTemplate": Field(
        (lambda v: v in PRINT_TEMPLATES,
         f"printTemplate must be one of the following values: {', '.join(PRINT_TEMPLATES)}"),
        optional=True),
}
