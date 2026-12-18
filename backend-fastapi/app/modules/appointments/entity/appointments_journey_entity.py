"""Pagination configs, sources and constants of the patient journey lists."""

from app.common.pipes.pagination import Config

SEEN = ("in_consultation", "completed")
TERMINAL_SITTINGS = ("Cancelled", "Not Available", "Checked Out")


def _config(columns: dict, sortable, searchable, default_sort, filterable=None) -> Config:
    return Config(columns=columns, sortable=sortable, searchable=searchable,
                  default_sort=default_sort, filterable=filterable or {})


def _own(*names: str, alias: str = "x") -> dict:
    return {n: f'{alias}."{n}"' for n in names}


_APPOINTMENT_SORT = ("appointmentDate", "startTime", "createdAt")
_APPOINTMENT_DEFAULT = (("appointmentDate", "DESC"), ("startTime", "DESC"), ("createdAt", "DESC"))
_DATE_FILTER = ("$eq", "$gte", "$lte")
APPOINTMENTS = _config(
    _own("appointmentDate", "startTime", "status", "createdAt", "reason", "notes"),
    (*_APPOINTMENT_SORT, "status"), ("reason", "notes"), _APPOINTMENT_DEFAULT,
    {"status": ("$eq", "$in"), "appointmentDate": _DATE_FILTER})
DOCTORS = _config(
    {**_own("createdAt", "updatedAt", "tenantId", "isActive", "email"),
     **{f"profile.{n}": f'up."{n}"'
        for n in ("firstName", "lastName", "specialization", "department")}},
    ("profile.firstName", "profile.lastName", "createdAt", "updatedAt"),
    ("email", "profile.firstName", "profile.lastName", "profile.specialization",
     "profile.department"),
    (("profile.firstName", "ASC"), ("profile.lastName", "ASC")),
    {"tenantId": ("$eq",), "isActive": ("$eq",)})
NOTES = _config(
    {**_own("appointmentDate", "startTime", "createdAt", "reason", "notes"),
     "prescription.additionalNotes": 'pr."additionalNotes"'},
    _APPOINTMENT_SORT, ("reason", "notes", "prescription.additionalNotes"), _APPOINTMENT_DEFAULT,
    {"appointmentDate": _DATE_FILTER})
AI_SUMMARIES = _config(
    _own("appointmentDate", "startTime", "createdAt", "reason"), _APPOINTMENT_SORT, ("reason",),
    _APPOINTMENT_DEFAULT, {"appointmentDate": _DATE_FILTER})
INVOICES = _config(
    _own("invoiceDate", "dueDate", "status", "total", "createdAt", "invoiceNumber"),
    ("invoiceDate", "dueDate", "status", "total", "createdAt"), ("invoiceNumber",),
    (("invoiceDate", "DESC"), ("createdAt", "DESC")),
    {"status": ("$eq", "$in"), "invoiceDate": _DATE_FILTER, "dueDate": _DATE_FILTER})
LAB_ORDERS = _config(
    _own("orderDate", "createdAt", "status", "priority", "paymentStatus", "id", "consultationId"),
    ("orderDate", "createdAt", "status", "priority"), ("id", "consultationId"),
    (("orderDate", "DESC"), ("createdAt", "DESC")),
    {"status": ("$eq", "$in"), "priority": ("$eq", "$in"), "paymentStatus": ("$eq", "$in"),
     "orderDate": _DATE_FILTER})
PRESCRIPTIONS = _config(
    _own("prescribedAt", "createdAt", "followUpDate", "additionalNotes", "entryMode",
         "followUpStatus"),
    ("prescribedAt", "createdAt", "followUpDate"), ("additionalNotes",),
    (("prescribedAt", "DESC"), ("createdAt", "DESC")),
    {"entryMode": ("$eq", "$in"), "followUpStatus": ("$eq", "$in"), "prescribedAt": _DATE_FILTER})
SITTINGS = _config(
    _own("scheduledDate", "scheduledTime", "createdAt", "status"),
    ("scheduledDate", "scheduledTime", "createdAt"), (),
    (("scheduledDate", "DESC"), ("scheduledTime", "DESC"), ("createdAt", "DESC")),
    {"status": ("$eq", "$in"), "scheduledDate": _DATE_FILTER})

DOCTORS_SOURCE = 'users x LEFT JOIN user_profiles up ON up."userId" = x.id AND up."deletedAt" IS NULL'
PRESCRIPTIONS_SOURCE = ('appointment_prescriptions x LEFT JOIN appointments a'
                        ' ON a.id = x."appointmentId" AND a."deletedAt" IS NULL')
WITH_PRESCRIPTION = ('appointments x LEFT JOIN appointment_prescriptions pr'
                     ' ON pr."appointmentId" = x.id AND pr."deletedAt" IS NULL')
