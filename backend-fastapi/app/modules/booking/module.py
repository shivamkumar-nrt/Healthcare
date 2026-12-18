"""Booking module wiring. The app loader serves `router` from here."""

from app.modules.booking.controller.booking_controller import router

__all__ = ["router"]
