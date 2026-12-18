"""Reports module wiring. The app loader serves `router` from here."""

from app.modules.reports.controller.reports_controller import router

__all__ = ["router"]
