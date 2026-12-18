"""IPD orders module wiring. The app loader serves `router` from here."""

from app.modules.ipd_orders.controller.ipd_orders_controller import router

__all__ = ["router"]
