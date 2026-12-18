"""Request validation schemas for pharmacy customer, doctor and supplier profiles."""

from app.core import dto
from app.core.pharmacy_http import choice, date_field, money, text_field, whole
from app.modules.pharmacy_core_profiles.entity.pharmacy_core_profiles_entity import SORTS

CUSTOMERS = {
    "page": whole("page", 1), "limit": whole("limit", 1, 100),
    "search": text_field("search", 80), "sortBy": choice("sortBy", tuple(SORTS), True),
    "sortOrder": choice("sortOrder", ("ASC", "DESC"), True),
    "hasDues": dto.Field(*dto.boolean("hasDues"), optional=True),
    "visitedWithinDays": whole("visitedWithinDays", 1, 3650)}
EXPOSURE_QUERY = {"amount": money("amount", decimals=None)}
HISTORY_QUERY = {"dateFrom": date_field("dateFrom", True), "dateTo": date_field("dateTo", True)}
