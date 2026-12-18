"""Pharmacy batches module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core_batches.controller.pharmacy_core_batches_controller import router

__all__ = ["router"]
