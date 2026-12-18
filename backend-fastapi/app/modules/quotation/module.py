"""Quotation module wiring. The app loader serves `router` from here."""

from app.modules.quotation.controller.quotation_controller import router

__all__ = ["router"]
