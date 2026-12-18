"""Query validation schema for the calendar stream."""

from app.modules.appointments.dto import appointments_dto as query_dto

CALENDAR = {**{k: query_dto.QUEUE[k] for k in ("appointmentDate", "search", "doctorId",
                                                 "branchId")},
            "dateFrom": query_dto.QUEUE["appointmentDate"],
            "dateTo": query_dto.QUEUE["appointmentDate"]}
