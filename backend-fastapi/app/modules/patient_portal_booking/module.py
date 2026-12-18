"""Patient portal booking module wiring. The app loader serves `router` from here."""

from app.modules.patient_portal_booking.controller.patient_portal_booking_controller import router

__all__ = ["router"]
