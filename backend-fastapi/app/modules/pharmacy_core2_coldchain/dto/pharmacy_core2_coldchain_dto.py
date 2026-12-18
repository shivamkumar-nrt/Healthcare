"""Request validation schemas for the cold-chain register."""

from app.core import dto
from app.core.dto import Field
from app.core.pharmacy_http import date_field, text_field, uuid_field

READING = {
    "celsius": Field(*dto.number("celsius", -40, 60)),
    "readingAt": date_field("readingAt", True),
    "actionTaken": text_field("actionTaken", 1000),
    "notes": text_field("notes", 1000),
}
LOG_QUERY = {"storageLocationId": uuid_field("storageLocationId", True),
             "dateFrom": date_field("dateFrom", True), "dateTo": date_field("dateTo", True)}
