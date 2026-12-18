"""Request validation schemas for reservations."""

from app.core.pharmacy_http import choice, text_field, uuid_field
from app.modules.pharmacy_core_reservations.entity.pharmacy_core_reservations_entity import STATUSES

QUERY = {"status": choice("status", STATUSES, True),
         "patientId": uuid_field("patientId", True), "branchId": uuid_field("branchId", True),
         "pharmacyId": uuid_field("pharmacyId", True)}
PAID = {"reference": text_field("reference", 120)}
RELEASE = {"reason": text_field("reason", 500, optional=False)}
