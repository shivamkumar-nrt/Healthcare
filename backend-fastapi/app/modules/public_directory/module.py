"""Public directory module wiring. The app loader serves `router` from here."""

from app.modules.public_directory.controller.public_directory_controller import router

__all__ = ["router"]
