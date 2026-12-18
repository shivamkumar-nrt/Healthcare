"""AI search module wiring. The app loader serves `router` from here."""

from app.modules.ai_search.controller.ai_search_controller import router

__all__ = ["router"]
