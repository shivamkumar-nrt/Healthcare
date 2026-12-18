"""Dashboard overview module wiring. The app loader serves `router` from here."""

from app.modules.dashboard_overview.controller.dashboard_overview_controller import router

__all__ = ["router"]
