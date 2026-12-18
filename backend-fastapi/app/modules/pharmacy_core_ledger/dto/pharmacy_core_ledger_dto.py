"""Request validation schemas for ledger seals."""

from app.core.dto import Field, one_of
from app.core.iso8601 import date_string
from app.modules.pharmacy_core_ledger.entity.pharmacy_core_ledger_entity import SCOPES

SEAL = {"scope": Field(*one_of("scope", SCOPES)),
        "periodStart": Field(*date_string("periodStart")),
        "periodEnd": Field(*date_string("periodEnd"))}
LIST_QUERY = {"scope": Field(*one_of("scope", SCOPES), optional=True)}
VERIFY_QUERY = {"scope": Field(*one_of("scope", SCOPES))}
