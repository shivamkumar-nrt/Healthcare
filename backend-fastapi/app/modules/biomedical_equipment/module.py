"""Biomedical equipment module wiring. The app loader serves `router` from here."""

from app.modules.biomedical_equipment.controller.biomedical_equipment_controller import router

__all__ = ["router"]
