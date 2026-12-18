"""Pharmacy prescription dispensing module wiring. The loader serves `router` from here."""

from app.modules.pharmacy_pos_rx.controller.pharmacy_pos_rx_controller import router

__all__ = ["router"]
