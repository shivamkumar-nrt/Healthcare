"""Patient portal browse module wiring. The app loader serves `router` from here."""

from app.modules.patient_portal_browse.controller.patient_portal_browse_controller import router

__all__ = ["router"]
