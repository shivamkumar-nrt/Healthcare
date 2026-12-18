"""IPD rounds module wiring. The app loader serves `router` from here."""

from app.modules.ipd_rounds.controller.ipd_rounds_controller import router

__all__ = ["router"]
