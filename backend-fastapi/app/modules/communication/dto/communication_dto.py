"""Request validation schemas for communication templates."""

import re

from app.core.dto import Field, boolean, one_of, string
from app.modules.communication.service import communication_templates_service as templates

def _pattern(key: str, expression: str, message: str) -> tuple:
    return ((lambda v: isinstance(v, str) and bool(re.fullmatch(expression, v)), message),)


def _provider_text(key: str, maximum: int, expression: str, message: str) -> Field:
    return Field(*_pattern(key, expression, message), *string(key, maximum), optional=True)


def _each_string(value) -> bool:
    return all(isinstance(v, str) for v in (value if isinstance(value, list) else [value]))


SAVE = {
    "subject": Field(*string("subject", 200, 1)),
    "body": Field(*string("body", 4000, 1)),
    "isActive": Field(*boolean("isActive"), optional=True),
    "whatsappTemplateName": _provider_text(
        "whatsappTemplateName", 120, r"[a-z0-9_]+",
        "WhatsApp template name can only contain lowercase letters, numbers and underscores."),
    "whatsappTemplateLanguage": _provider_text(
        "whatsappTemplateLanguage", 10, r"[a-zA-Z]{2,3}(_[A-Z]{2})?",
        "WhatsApp template language must look like en, hi or en_US."),
    "whatsappTemplateParams": Field(
        (_each_string, "each value in whatsappTemplateParams must be a string"),
        (lambda v: isinstance(v, list) and len(v) <= 20,
         "whatsappTemplateParams must contain no more than 20 elements"),
        (lambda v: isinstance(v, list), "whatsappTemplateParams must be an array"),
        optional=True),
    "smsDltTemplateId": _provider_text(
        "smsDltTemplateId", 40, r"[0-9A-Za-z_-]+",
        "DLT template id can only contain letters and numbers."),
}
PREVIEW = {"subject": Field(*string("subject", 200)), "body": Field(*string("body", 4000))}
TEST = {"recipient": Field(*string("recipient", 160, 5))}
CHANNEL = {"enabled": Field(*boolean("enabled"))}
PARAMS = {
    "eventId": Field(*one_of("eventId", templates.EVENT_IDS)),
    "channel": Field(*one_of("channel", templates.CHANNELS)),
    "language": Field(*one_of("language", templates.LANGUAGES)),
}
