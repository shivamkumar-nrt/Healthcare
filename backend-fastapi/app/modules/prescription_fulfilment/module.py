"""Prescription fulfilment module wiring. The app loader serves `router` from here."""

from app.modules.prescription_fulfilment.controller.prescription_fulfilment_controller import router

__all__ = ["router"]
