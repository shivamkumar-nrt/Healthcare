"""Assets module wiring. The app loader serves `router` from here."""

from app.modules.assets.controller.assets_controller import router

__all__ = ["router"]
