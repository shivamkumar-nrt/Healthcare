"""Public patient-portal module wiring. The app loader serves `router` from here."""

from app.modules.patient_portal_public.controller.patient_portal_public_controller import router

__all__ = ["router"]
