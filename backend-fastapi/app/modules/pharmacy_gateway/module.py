"""Pharmacy payment gateway module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_gateway.controller.pharmacy_gateway_controller import router

__all__ = ["router"]
