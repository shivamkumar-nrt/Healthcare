"""Patient portal prescriptions module wiring. The app loader serves `router` from here."""

from app.modules.patient_portal_prescriptions.controller.patient_portal_prescriptions_controller import router

__all__ = ["router"]
