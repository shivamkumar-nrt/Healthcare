"""Insurance patient links module wiring. The app loader serves `router` from here."""

from app.modules.insurance_patient_links.controller.insurance_patient_links_controller import router

__all__ = ["router"]
