"""Patient procedure booking module wiring. The app loader serves `router` from here."""

from app.modules.patient_portal_procedure_booking.controller.patient_portal_procedure_booking_controller import router

__all__ = ["router"]
