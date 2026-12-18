"""Dashboard module wiring. The app loader serves `router` from here."""

from app.modules.dashboard.controller.dashboard_controller import router

__all__ = ["router"]
