"""Pharmacy public module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_public.controller.pharmacy_public_controller import router

__all__ = ["router"]
