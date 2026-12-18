"""Medical masters module wiring. The app loader serves `router` from here."""

from app.modules.medical_masters.controller.medical_masters_controller import router

__all__ = ["router"]
