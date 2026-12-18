"""Biomedical reports module wiring. The app loader serves `router` from here."""

from app.modules.biomedical_reports.controller.biomedical_reports_controller import router

__all__ = ["router"]
