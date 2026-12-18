"""Request validation schemas for patient portal booking."""

import re

from app.core.dto import Field, enum_of, string, uuid_value
from app.modules.patient_portal_public.dto.patient_portal_public_dto import DATE, VISIT_TYPES

_TIME = r"([01][0-9]|2[0-3]):[0-5][0-9]"
START = Field(
    (lambda v: isinstance(v, str) and re.fullmatch(_TIME, v) is not None,
     "startTime must be in HH:mm format."),
    (lambda v: isinstance(v, str), "startTime must be a string"))
NOTES = Field(*string("notes", 2000), optional=True)
CREATE = {
    **{key: Field(*uuid_value(key)) for key in
       ("tenantId", "doctorId", "departmentId", "branchId")},
    "appointmentDate": DATE,
    "startTime": START,
    "visitType": Field(*enum_of("visitType", VISIT_TYPES), optional=True),
    "reason": Field(*string("reason", 1000), optional=True),
    "notes": NOTES,
    "consultationTypeId": Field(*uuid_value("consultationTypeId"), optional=True),
}
RESCHEDULE = {"appointmentDate": DATE, "startTime": START, "notes": NOTES}
