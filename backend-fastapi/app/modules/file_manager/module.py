"""File manager module wiring. The app loader serves `router` from here."""

from app.modules.file_manager.controller.file_manager_controller import router

__all__ = ["router"]
