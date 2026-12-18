"""Auth module wiring. The app loader serves `router` from here."""

from app.modules.auth.controller.auth_controller import router

__all__ = ["router"]
