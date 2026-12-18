"""Blood-bank inventory module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_inventory.controller.blood_bank_inventory_controller import router

__all__ = ["router"]
