"""Knowledge base module wiring. The app loader serves `router` from here."""

from app.modules.knowledge_base.controller.knowledge_base_controller import router

__all__ = ["router"]
