"""COD remittance module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_cod_remittance.controller.pharmacy_cod_remittance_controller import router

__all__ = ["router"]
