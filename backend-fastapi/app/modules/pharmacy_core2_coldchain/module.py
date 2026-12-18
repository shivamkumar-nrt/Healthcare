"""Pharmacy cold-chain module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core2_coldchain.controller.pharmacy_core2_coldchain_controller import router

__all__ = ["router"]
