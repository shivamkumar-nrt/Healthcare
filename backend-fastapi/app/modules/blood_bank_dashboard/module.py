"""Blood bank dashboard module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_dashboard.controller.blood_bank_dashboard_controller import router

__all__ = ["router"]
