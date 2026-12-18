"""Query validation schema for biomedical dashboard and reports."""

from app.core import biomedical as bme
from app.core.dto import Field, uuid_value

QUERY = {
    "branchId": Field(*uuid_value("branchId"), optional=True),
    "from": Field(*bme.date_strict("from"), optional=True),
    "to": Field(*bme.date_strict("to"), optional=True),
}
CHANGES = {key: bme.empty_to_undefined for key in QUERY}
