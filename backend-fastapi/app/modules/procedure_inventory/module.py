"""Procedure inventory module wiring. The app loader serves `router` from here."""

from app.modules.procedure_inventory.controller.procedure_inventory_controller import router

__all__ = ["router"]
