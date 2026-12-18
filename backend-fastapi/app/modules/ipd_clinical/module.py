"""IPD clinical module wiring. The app loader serves `router` from here."""

from app.modules.ipd_clinical.controller.ipd_clinical_controller import router

__all__ = ["router"]
