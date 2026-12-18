"""Pharmacy importers module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_imports.controller.pharmacy_imports_controller import router

__all__ = ["router"]
