"""Patient portal records module wiring. The app loader serves `router` from here."""

from app.modules.patient_portal_records.controller.patient_portal_records_controller import router

__all__ = ["router"]
