"""Blood bank requests module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_requests.controller.blood_bank_requests_controller import router

__all__ = ["router"]
