"""Admission drafts module wiring. The app loader serves `router` from here."""

from app.modules.ipd_admission_drafts.controller.ipd_admission_drafts_controller import router

__all__ = ["router"]
