"""Request validation schemas for the IPD bed board."""

from app.core.dto import Field, one_of, string, uuid_value
from app.modules.ipd_beds.entity.ipd_beds_entity import BED_STATUSES

QUERY = {
    "branchId": Field(*uuid_value("branchId"), optional=True),
    "buildingId": Field(*uuid_value("buildingId"), optional=True),
    "wardId": Field(*uuid_value("wardId"), optional=True),
    "status": Field(*one_of("status", BED_STATUSES), optional=True),
}
RESERVE = {"patientId": Field(*uuid_value("patientId")),
           "note": Field(*string("note", 500), optional=True)}
STATUS = {"status": Field(*one_of("status", ("Vacant", "Out of Service"))),
          "note": Field(*string("note", 500, 3))}
