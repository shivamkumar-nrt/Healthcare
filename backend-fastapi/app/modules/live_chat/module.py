"""Live chat module wiring. The app loader serves `router` from here."""

from app.modules.live_chat.controller.live_chat_controller import router

__all__ = ["router"]
