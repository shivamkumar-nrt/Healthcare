"""Features module wiring. The app loader serves `router` from here."""

from app.modules.features.controller.features_controller import router

__all__ = ["router"]
