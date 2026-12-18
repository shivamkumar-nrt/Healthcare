"""Procedure rooms module wiring. The app loader serves `router` from here."""

from app.modules.procedure_rooms.controller.procedure_rooms_controller import router

__all__ = ["router"]
