"""Consultation summary module wiring. The app loader serves `router` from here."""

from app.modules.consultation_summary.controller.consultation_summary_controller import router

__all__ = ["router"]
