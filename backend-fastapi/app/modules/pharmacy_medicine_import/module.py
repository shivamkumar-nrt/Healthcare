"""Pharmacy medicine import module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_medicine_import.controller.pharmacy_medicine_import_controller import router

__all__ = ["router"]
