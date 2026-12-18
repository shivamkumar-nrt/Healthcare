"""Pharmacy catalogue masters module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core_masters.controller.pharmacy_core_masters_controller import router

__all__ = ["router"]
