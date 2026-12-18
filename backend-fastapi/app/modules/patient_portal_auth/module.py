"""Patient portal auth module wiring. The app loader serves `router` from here."""

from app.modules.patient_portal_auth.controller.patient_portal_auth_controller import router

__all__ = ["router"]
