"""Request validation schemas for settings/general and settings/branding."""

from app.core.dto import Field
from app.core.urls import is_url
from app.common.pipes.validation import is_email, is_india_phone
from app.modules.settings.entity.general import HEX


def _hex(key: str) -> Field:
    return Field((lambda v: isinstance(v, str) and bool(HEX.fullmatch(v)),
                  f"{key} must be a hexadecimal color"), optional=True)


def _text(key: str) -> Field:
    return Field((lambda v: isinstance(v, str), f"{key} must be a string"), optional=True)


def _email(key: str) -> Field:
    return Field((is_email, f"{key} must be an email"), optional=True)


def _length(value) -> int | None:
    return len(value) if isinstance(value, (str, list)) else None


def _symbol_message(value) -> str:
    size = _length(value)
    if not value or (size is not None and size < 1):
        return "currencySymbol must be longer than or equal to 1 characters"
    if size is not None and size > 8:
        return "currencySymbol must be shorter than or equal to 8 characters"
    return ("currencySymbol must be longer than or equal to 1 and shorter than or equal to 8"
            " characters")


GENERAL_FIELDS = {
    "clinicName": _text("clinicName"),
    "tagline": _text("tagline"),
    "description": _text("description"),
    "primaryColor": _hex("primaryColor"),
    "secondaryColor": _hex("secondaryColor"),
    "accentColor": _hex("accentColor"),
    "logoUrl": _text("logoUrl"),
    "faviconUrl": _text("faviconUrl"),
    "phoneNumber": Field(
        (is_india_phone, "phoneNumber must be a valid Indian phone number."),
        (lambda v: isinstance(v, str), "phoneNumber must be a string"), optional=True),
    "emailAddress": _email("emailAddress"),
    "website": Field((lambda v: is_url(v, require_protocol=True), "website must be a URL address"),
                     optional=True),
    "timezone": _text("timezone"),
    "language": _text("language"),
    "currency": _text("currency"),
    "dateFormat": _text("dateFormat"),
}


def branding_fields(body) -> dict:
    symbol = body.get("currencySymbol") if isinstance(body, dict) else None
    return {
        "primaryColor": _hex("primaryColor"),
        "secondaryColor": _hex("secondaryColor"),
        "accentColor": _hex("accentColor"),
        "appName": _text("appName"),
        "tagline": _text("tagline"),
        "description": _text("description"),
        "metaTitle": _text("metaTitle"),
        "metaDescription": _text("metaDescription"),
        "supportEmail": _email("supportEmail"),
        "currencySymbol": Field(
            (lambda v: isinstance(v, str) and 1 <= len(v) <= 8, _symbol_message(symbol)),
            (lambda v: isinstance(v, str), "currencySymbol must be a string"), optional=True),
        "logoUrl": _text("logoUrl"),
        "faviconUrl": _text("faviconUrl"),
    }
