"""Role change requests module wiring. The app loader serves `router` from here."""

from app.modules.role_change_requests.controller.role_change_requests_controller import router

__all__ = ["router"]
