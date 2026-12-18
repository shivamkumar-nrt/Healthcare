"""Biomedical tickets module wiring. The app loader serves `router` from here."""

from app.modules.biomedical_tickets.controller.biomedical_tickets_controller import router

__all__ = ["router"]
