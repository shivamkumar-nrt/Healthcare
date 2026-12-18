"""Patient portal payments module wiring. The app loader serves `router` from here."""

from app.modules.patient_portal_payments.controller.patient_portal_payments_controller import router

__all__ = ["router"]
