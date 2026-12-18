"""Users module wiring. The app loader serves `router` from here."""

from app.modules.users.controller.users_controller import router

__all__ = ["router"]
