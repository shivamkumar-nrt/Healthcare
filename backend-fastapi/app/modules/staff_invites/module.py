"""Staff Invites module wiring. The app loader serves `router` from here."""

from app.modules.staff_invites.controller.staff_invites_controller import router

__all__ = ["router"]
