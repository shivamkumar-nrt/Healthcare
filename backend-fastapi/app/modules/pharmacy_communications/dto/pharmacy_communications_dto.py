"""Request validation schemas for pharmacy communications."""

import re

from app.core.dto import Field
from app.core.pharmacy_http import choice, date_field, text_field, uuid_field, whole
from app.modules.pharmacy_communications.entity.pharmacy_communications_entity import CHANNELS, LOG_STATUSES

RANGE = {"dateFrom": date_field("dateFrom", True), "dateTo": date_field("dateTo", True),
         "branchId": uuid_field("branchId", True)}
_EVENT = re.compile(r"[a-z0-9_]+")
LOG = {
    "channel": choice("channel", CHANNELS, True),
    "status": choice("status", LOG_STATUSES, True),
    "eventId": Field((lambda v: isinstance(v, str) and bool(_EVENT.fullmatch(v)),
                      "eventId must match /^[a-z0-9_]+$/ regular expression"),
                     (lambda v: isinstance(v, str) and len(v) <= 60,
                      "eventId must be shorter than or equal to 60 characters"),
                     (lambda v: isinstance(v, str), "eventId must be a string"), optional=True),
    # Rules are listed in the order class-validator runs them, so reverse the three above.
    "page": whole("page", 1), "limit": whole("limit", 1, 100), "sortBy": text_field("sortBy", 60),
    **RANGE}
LOG["eventId"].rules = tuple(reversed(LOG["eventId"].rules))
