"""Pharmacy GST returns module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core_gstr.controller.pharmacy_core_gstr_controller import router

__all__ = ["router"]
