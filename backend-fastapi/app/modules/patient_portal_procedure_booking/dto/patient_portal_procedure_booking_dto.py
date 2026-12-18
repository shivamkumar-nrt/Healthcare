"""Request validation schema for a patient's procedure booking."""

from app.core.dto import Field, enum_of, string, uuid_value
from app.modules.patient_portal_booking.dto.patient_portal_booking_dto import START
from app.modules.patient_portal_public.dto.patient_portal_public_dto import DATE

CREATE = {
    **{key: Field(*uuid_value(key)) for key in ("tenantId", "doctorId", "branchId")},
    "appointmentDate": DATE,
    "startTime": START,
    "bookingType": Field(*enum_of("bookingType", ("catalog", "package"))),
    "procedureId": Field(*uuid_value("procedureId"), optional=True),
    "packageId": Field(*uuid_value("packageId"), optional=True),
    "notes": Field(*string("notes", 2000), optional=True),
}
