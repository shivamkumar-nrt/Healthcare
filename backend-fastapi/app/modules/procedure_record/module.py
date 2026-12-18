"""Procedure record module wiring. The app loader serves `router` from here."""

from app.modules.procedure_record.controller.procedure_record_controller import router

__all__ = ["router"]
