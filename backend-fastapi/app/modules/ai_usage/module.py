"""AI usage module wiring. The app loader serves `router` from here."""

from app.modules.ai_usage.controller.ai_usage_controller import router

__all__ = ["router"]
