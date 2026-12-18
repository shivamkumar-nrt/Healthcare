"""IPD billing module wiring. The app loader serves `router` from here."""

from app.modules.ipd_billing.controller.ipd_billing_controller import router

__all__ = ["router"]
