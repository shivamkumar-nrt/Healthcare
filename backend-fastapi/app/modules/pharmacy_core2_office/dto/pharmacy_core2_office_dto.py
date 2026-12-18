"""Request validation schemas for the pharmacy office routes."""

from app.core.dto import Field
from app.core.pharmacy_http import choice, date_field, flag, money, text_field, uuid_field, whole
from app.modules.pharmacy_core2_office.entity.pharmacy_core2_office_entity import EXPORT_FORMATS, EXPORT_KINDS, LANGUAGES, TEMPLATES

PIN = {"pin": text_field("pin", 12, False)}
EXPORT_QUERY = {"kind": choice("kind", EXPORT_KINDS, True),
                "limit": whole("limit", 1, 500)}
EXPORT = {
    "kind": choice("kind", EXPORT_KINDS),
    "format": choice("format", EXPORT_FORMATS),
    "dateFrom": date_field("dateFrom"), "dateTo": date_field("dateTo"),
    "branchId": uuid_field("branchId", True), "mode": text_field("mode", 20),
    "voucherCount": whole("voucherCount", 0, None, False),
    "totalValue": money("totalValue"),
    "content": Field((lambda v: isinstance(v, str), "content must be a string")),
}
TEMPLATE = {
    "templateKey": choice("templateKey", tuple(TEMPLATES)),
    "language": choice("language", LANGUAGES),
    "title": text_field("title", 200, False),
    "body": text_field("body", 4000, False),
    "isActive": flag("isActive"),
}
ERASE = {"reason": text_field("reason", 500, False)}
