"""Tax rates module wiring. The app loader serves `router` from here."""

from app.modules.tax_rates.controller.tax_rates_controller import router

__all__ = ["router"]
