"""IPD nursing module wiring. The app loader serves `router` from here."""

from app.modules.ipd_nursing.controller.ipd_nursing_controller import router

__all__ = ["router"]
