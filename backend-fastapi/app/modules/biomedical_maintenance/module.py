"""Biomedical maintenance module wiring. The app loader serves `router` from here."""

from app.modules.biomedical_maintenance.controller.biomedical_maintenance_controller import router

__all__ = ["router"]
