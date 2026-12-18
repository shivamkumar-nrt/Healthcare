"""IPD AI scribe module wiring. The app loader serves `router` from here."""

from app.modules.ipd_ai.controller.ipd_ai_controller import router

__all__ = ["router"]
