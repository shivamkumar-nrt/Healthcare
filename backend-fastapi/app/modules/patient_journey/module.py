"""Patient journey module wiring. The app loader serves `router` from here."""

from app.modules.patient_journey.controller.patient_journey_controller import router

__all__ = ["router"]
