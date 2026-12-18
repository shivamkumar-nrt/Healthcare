"""Notifications module wiring. The app loader serves `router` from here."""

from app.modules.notifications.controller.notifications_controller import router

__all__ = ["router"]
