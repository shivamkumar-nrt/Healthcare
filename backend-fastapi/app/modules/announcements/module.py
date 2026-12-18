"""Announcements module wiring. The app loader serves `router` from here."""

from app.modules.announcements.controller.announcements_controller import router

__all__ = ["router"]
