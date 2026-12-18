"""Request validation schemas for IPD consults."""

from app.core.dto import Field, one_of, string, uuid_value
from app.modules.ipd_consults.entity.ipd_consults_entity import STATUSES, URGENCIES

CREATE_FIELDS = {
    "departmentId": Field(*uuid_value("departmentId"), optional=True),
    "doctorId": Field(*uuid_value("doctorId"), optional=True),
    "urgency": Field(*one_of("urgency", URGENCIES)),
    "reason": Field(*string("reason", 1000, 5)),
}
REASON_FIELDS = {"reason": Field(*string("reason", 1000, 3))}
COMPLETE_FIELDS = {
    "clinicalNoteId": Field(*uuid_value("clinicalNoteId")),
    "visitId": Field(*uuid_value("visitId"), optional=True),
}
QUEUE_FIELDS = {
    "scope": Field(*one_of("scope", ("mine", "raised", "all")), optional=True),
    "status": Field(*one_of("status", STATUSES), optional=True),
    "branchId": Field(*uuid_value("branchId"), optional=True),
}
