"""Procedure catalogue module wiring. The app loader serves `router` from here."""

from app.modules.procedure_catalog.controller.procedure_catalog_controller import router

__all__ = ["router"]
