"""In-patient pharmacy module wiring. The app loader serves `router` from here."""

from app.modules.ipd_pharmacy.controller.ipd_pharmacy_controller import router

__all__ = ["router"]
