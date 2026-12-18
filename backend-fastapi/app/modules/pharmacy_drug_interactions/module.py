"""Drug-interactions module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_drug_interactions.controller.pharmacy_drug_interactions_controller import router

__all__ = ["router"]
