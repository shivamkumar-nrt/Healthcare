"""Roles module wiring. The app loader serves `router` from here."""

from app.modules.roles.controller.roles_controller import router

__all__ = ["router"]
