"""Blood bank donation rules module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_donation_rules.controller.blood_bank_donation_rules_controller import router

__all__ = ["router"]
