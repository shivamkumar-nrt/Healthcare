"""IPD reports module wiring. The app loader serves `router` from here."""

from app.modules.ipd_reports.controller.ipd_reports_controller import router

__all__ = ["router"]
