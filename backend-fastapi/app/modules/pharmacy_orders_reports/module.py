"""Pharmacy order reports module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_orders_reports.controller.pharmacy_orders_reports_controller import router

__all__ = ["router"]
