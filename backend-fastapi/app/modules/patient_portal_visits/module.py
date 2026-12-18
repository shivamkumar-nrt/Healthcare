"""Patient portal visits module wiring. The app loader serves `router` from here."""

from app.modules.patient_portal_visits.controller.patient_portal_visits_controller import router

__all__ = ["router"]
