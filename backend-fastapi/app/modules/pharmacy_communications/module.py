"""Pharmacy communications module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_communications.controller.pharmacy_communications_controller import router

__all__ = ["router"]
